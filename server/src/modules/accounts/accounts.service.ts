import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountType,
  AdjustmentActorRole,
  LedgerEntryType,
  Prisma,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  CustomerDemoAdjustmentDto,
  CustomerSetDemoBalanceDto,
  UpdateAccountStatusDto,
} from './dto/account.dto';

interface LockedAccountRow {
  id: string;
  userId: string;
  accountNumber: string;
  accountType: AccountType;
  balance: Prisma.Decimal | string;
  currency: string;
  isActive: boolean;
}

export interface AuthoritativeBalanceAdjustmentParams {
  accountId: string;
  adjustmentType?: 'CREDIT' | 'DEBIT';
  amount?: string;
  targetBalance?: string;
  reason: string;
  idempotencyKey: string;
  actorRole: 'ADMIN' | 'CUSTOMER' | 'SYSTEM';
  actorUserId?: string | null;
  requireActiveAccount?: boolean;
}

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async listUserAccounts(userId: string) {
    return this.prisma.account.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        accountNumber: true,
        accountType: true,
        balance: true,
        currency: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listActiveUserAccounts(userId: string) {
    return this.prisma.account.findMany({
      where: { userId, isActive: true },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        accountNumber: true,
        accountType: true,
        balance: true,
        currency: true,
        isActive: true,
      },
    });
  }

  async getAccountForUser(accountId: string, userId: string) {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        id: true,
        userId: true,
        accountNumber: true,
        accountType: true,
        balance: true,
        currency: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!account) {
      throw new NotFoundException('Account not found');
    }

    if (account.userId !== userId) {
      throw new ForbiddenException('Access denied to account owned by another user');
    }

    return account;
  }

  async updateAccountStatus(accountId: string, dto: UpdateAccountStatusDto) {
    const existing = await this.prisma.account.findUnique({
      where: { id: accountId },
    });
    if (!existing) {
      throw new NotFoundException('Account not found');
    }

    return this.prisma.account.update({
      where: { id: accountId },
      data: { isActive: dto.isActive },
      select: {
        id: true,
        userId: true,
        accountNumber: true,
        accountType: true,
        balance: true,
        currency: true,
        isActive: true,
        updatedAt: true,
      },
    });
  }

  /**
   * Single authoritative ledger-backed balance adjustment path shared by both
   * administrator operations and customer demo calibration (delta or target balance).
   */
  async executeAuthoritativeBalanceAdjustment(
    params: AuthoritativeBalanceAdjustmentParams,
  ) {
    const isTargetMode = params.targetBalance !== undefined;
    const MAX_DEMO_BALANCE = new Prisma.Decimal('999999999.99');

    let requestedTarget: Prisma.Decimal | null = null;
    let deltaAmountInput: Prisma.Decimal | null = null;
    let explicitEntryType: LedgerEntryType | null = null;

    if (isTargetMode) {
      const rawTarget = (params.targetBalance ?? '').trim();
      if (!/^\d+(\.\d{1,2})?$/.test(rawTarget)) {
        throw new BadRequestException(
          'New balance must be a non-negative decimal with up to 2 decimal places',
        );
      }
      requestedTarget = new Prisma.Decimal(rawTarget);
      if (requestedTarget.lt(0) || requestedTarget.gt(MAX_DEMO_BALANCE)) {
        throw new BadRequestException(
          'New balance must be between 0.00 and 999,999,999.99',
        );
      }
    } else {
      const rawAmount = (params.amount ?? '').trim();
      if (!/^\d+(\.\d{1,2})?$/.test(rawAmount)) {
        throw new BadRequestException(
          'Adjustment amount must be a positive decimal with up to 2 decimal places',
        );
      }
      deltaAmountInput = new Prisma.Decimal(rawAmount);
      if (deltaAmountInput.lte(0) || deltaAmountInput.gt(MAX_DEMO_BALANCE)) {
        throw new BadRequestException(
          'Adjustment amount must be greater than zero and within simulator bounds',
        );
      }
      explicitEntryType =
        params.adjustmentType === 'CREDIT'
          ? LedgerEntryType.CREDIT
          : LedgerEntryType.DEBIT;
    }

    const reason = params.reason.trim();
    if (!reason || /[\x00-\x1F\x7F]/.test(reason)) {
      throw new BadRequestException('A valid adjustment reason is required');
    }

    const rawKey = params.idempotencyKey.trim();
    if (!rawKey) {
      throw new BadRequestException('Idempotency key is required');
    }

    const scopedKey =
      params.actorRole === 'CUSTOMER'
        ? isTargetMode
          ? `cust-bal-${params.actorUserId}:${rawKey}`
          : `cust-adj-${params.actorUserId}:${rawKey}`
        : params.actorRole === 'SYSTEM'
          ? `sys-adj:${rawKey}`
          : rawKey;

    // Database-enforced idempotency check prior to locking
    const existingAdj = await this.prisma.accountAdjustment.findUnique({
      where: { idempotencyKey: scopedKey },
      include: {
        transaction: { select: { referenceNumber: true } },
        account: { select: { accountNumber: true, currency: true } },
      },
    });

    if (existingAdj) {
      const detailMatches = isTargetMode
        ? existingAdj.resultingBalance.eq(requestedTarget!)
        : existingAdj.adjustmentType === explicitEntryType &&
          existingAdj.amount.eq(deltaAmountInput!);

      if (
        existingAdj.accountId !== params.accountId ||
        !detailMatches ||
        existingAdj.reason !== reason ||
        existingAdj.actorRole !== params.actorRole ||
        (params.actorUserId && existingAdj.actorUserId !== params.actorUserId)
      ) {
        throw new ConflictException(
          'Idempotency key cannot be reused with different adjustment details',
        );
      }

      return {
        adjustmentId: existingAdj.id,
        accountId: existingAdj.accountId,
        accountNumber: existingAdj.account.accountNumber,
        referenceNumber: existingAdj.transaction.referenceNumber,
        adjustmentType: existingAdj.adjustmentType,
        actorRole: existingAdj.actorRole,
        actorIdentifier: existingAdj.actorIdentifier ?? 'System',
        amount: existingAdj.amount.toFixed(2),
        previousBalance: existingAdj.previousBalance.toFixed(2),
        resultingBalance: existingAdj.resultingBalance.toFixed(2),
        currency: existingAdj.account.currency,
        reason: existingAdj.reason,
        createdAt: existingAdj.createdAt,
        idempotentReplay: true,
      };
    }

    let actor: {
      id: string;
      email: string | null;
      phoneNumber: string;
      fullName: string;
    } | null = null;
    if (params.actorRole !== 'SYSTEM') {
      if (!params.actorUserId) {
        throw new BadRequestException('Acting user identifier is required');
      }
      actor = await this.prisma.user.findUnique({
        where: { id: params.actorUserId },
        select: { id: true, email: true, phoneNumber: true, fullName: true },
      });
      if (!actor) {
        throw new NotFoundException('Acting user not found');
      }
    }
    const actorIdentifier =
      params.actorRole === 'SYSTEM'
        ? 'SYSTEM'
        : (actor?.email ?? actor?.phoneNumber ?? actor?.id ?? 'UNKNOWN');

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<LockedAccountRow[]>`
        SELECT id, "userId", "accountNumber", "accountType", balance, currency, "isActive"
        FROM accounts
        WHERE id = ${params.accountId}
        FOR UPDATE
      `;

      const account = locked[0];
      if (!account) {
        throw new NotFoundException('Account not found');
      }

      if (account.accountType === AccountType.EXTERNAL_CLEARING) {
        throw new BadRequestException(
          'Settlement account cannot be manually adjusted',
        );
      }

      if (
        params.actorRole === 'CUSTOMER' &&
        account.userId !== params.actorUserId
      ) {
        throw new ForbiddenException(
          'Access denied to account owned by another user',
        );
      }

      if (params.requireActiveAccount && !account.isActive) {
        throw new BadRequestException('Selected account is inactive');
      }

      const previousBalance = new Prisma.Decimal(account.balance);

      let entryType: LedgerEntryType;
      let deltaAmount: Prisma.Decimal;
      let resultingBalance: Prisma.Decimal;

      if (isTargetMode) {
        const diff = requestedTarget!.sub(previousBalance);
        if (diff.eq(0)) {
          throw new BadRequestException(
            'New balance must differ from the current balance',
          );
        }
        entryType = diff.gt(0)
          ? LedgerEntryType.CREDIT
          : LedgerEntryType.DEBIT;
        deltaAmount = diff.abs();
        resultingBalance = requestedTarget!;
      } else {
        entryType = explicitEntryType!;
        deltaAmount = deltaAmountInput!;
        resultingBalance =
          entryType === LedgerEntryType.CREDIT
            ? previousBalance.add(deltaAmount)
            : previousBalance.sub(deltaAmount);
      }

      if (resultingBalance.lt(0) || resultingBalance.gt(MAX_DEMO_BALANCE)) {
        throw new BadRequestException(
          'Adjustment would result in an out-of-range balance',
        );
      }

      await tx.account.update({
        where: { id: account.id },
        data: { balance: resultingBalance },
      });

      const owner = await tx.user.findUnique({
        where: { id: account.userId },
        select: { fullName: true },
      });

      const referenceNumber = `ADJ-${randomBytes(4).toString('hex').toUpperCase()}`;
      const now = new Date();
      const prefixLabel =
        params.actorRole === 'ADMIN'
          ? 'Admin'
          : params.actorRole === 'SYSTEM'
            ? 'System'
            : isTargetMode
              ? 'Customer Settings Set Balance'
              : 'Customer Settings';

      const txType =
        params.actorRole === 'CUSTOMER'
          ? TransactionType.CUSTOMER_ADJUSTMENT
          : TransactionType.ADMIN_ADJUSTMENT;

      const ownerName = owner?.fullName ?? 'Account Holder';
      const counterpartyLabel =
        params.actorRole === 'ADMIN'
          ? 'Administrator Adjustment'
          : params.actorRole === 'SYSTEM'
            ? 'System Adjustment'
            : 'Settings Balance Update';

      const createdTx = await tx.transaction.create({
        data: {
          referenceNumber,
          idempotencyKey: `adj-${scopedKey}`,
          senderUserId:
            entryType === LedgerEntryType.DEBIT
              ? account.userId
              : params.actorRole === 'ADMIN'
                ? (params.actorUserId ?? null)
                : null,
          senderName:
            entryType === LedgerEntryType.DEBIT
              ? ownerName
              : counterpartyLabel,
          recipientUserId:
            entryType === LedgerEntryType.CREDIT ? account.userId : null,
          sourceAccountId: account.id,
          recipientAccountId:
            entryType === LedgerEntryType.CREDIT ? account.id : null,
          recipientAccountNumber: account.accountNumber,
          recipientName:
            entryType === LedgerEntryType.CREDIT
              ? ownerName
              : counterpartyLabel,
          amount: deltaAmount,
          serviceCharge: '0.00',
          vat: '0.00',
          totalDebit: entryType === LedgerEntryType.DEBIT ? deltaAmount : '0.00',
          currency: account.currency,
          transactionType: txType,
          reason,
          description: `${prefixLabel} ${entryType}: ${reason}`,
          status: TransactionStatus.SUCCESS,
          completedAt: now,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          transactionId: createdTx.id,
          accountId: account.id,
          entryType,
          amount: deltaAmount,
          currency: account.currency,
        },
      });

      const adjustment = await tx.accountAdjustment.create({
        data: {
          accountId: account.id,
          adminUserId:
            params.actorRole === 'ADMIN' ? (params.actorUserId ?? null) : null,
          actorUserId:
            params.actorRole === 'SYSTEM' ? null : (params.actorUserId ?? null),
          actorRole: params.actorRole as AdjustmentActorRole,
          actorIdentifier,
          transactionId: createdTx.id,
          adjustmentType: entryType,
          amount: deltaAmount,
          previousBalance,
          resultingBalance,
          reason,
          idempotencyKey: scopedKey,
        },
      });

      await tx.adminAuditLog.create({
        data: {
          adminUserId:
            params.actorRole === 'ADMIN' ? (params.actorUserId ?? null) : null,
          adminIdentifier: actorIdentifier,
          actionType:
            params.actorRole === 'ADMIN'
              ? 'ACCOUNT_ADJUSTMENT'
              : params.actorRole === 'SYSTEM'
                ? 'SYSTEM_BALANCE_ADJUSTMENT'
                : 'CUSTOMER_DEMO_BALANCE_CONFIG',
          targetType: 'ACCOUNT',
          targetId: account.id,
          outcome: 'SUCCESS',
          metadata: {
            mode: isTargetMode ? 'SET_BALANCE' : 'DELTA',
            actorRole: params.actorRole,
            actorIdentifier,
            adjustmentId: adjustment.id,
            referenceNumber,
            adjustmentType: entryType,
            amount: deltaAmount.toFixed(2),
            previousBalance: previousBalance.toFixed(2),
            resultingBalance: resultingBalance.toFixed(2),
            reason,
          },
        },
      });

      return {
        adjustmentId: adjustment.id,
        accountId: account.id,
        accountNumber: account.accountNumber,
        referenceNumber,
        adjustmentType: entryType,
        actorRole: adjustment.actorRole,
        actorIdentifier,
        amount: deltaAmount.toFixed(2),
        previousBalance: previousBalance.toFixed(2),
        resultingBalance: resultingBalance.toFixed(2),
        currency: account.currency,
        reason,
        createdAt: adjustment.createdAt,
        idempotentReplay: false,
      };
    });
  }

  async adjustCustomerDemoBalance(
    accountId: string,
    userId: string,
    dto: CustomerDemoAdjustmentDto,
  ) {
    return this.executeAuthoritativeBalanceAdjustment({
      accountId,
      adjustmentType: dto.adjustmentType,
      amount: dto.amount,
      reason: dto.reason,
      idempotencyKey: dto.idempotencyKey,
      actorRole: 'CUSTOMER',
      actorUserId: userId,
      requireActiveAccount: true,
    });
  }

  async setCustomerDemoBalance(
    accountId: string,
    userId: string,
    dto: CustomerSetDemoBalanceDto,
  ) {
    const reason =
      dto.reason?.trim() || 'Account balance updated in Settings';
    return this.executeAuthoritativeBalanceAdjustment({
      accountId,
      targetBalance: dto.newBalance,
      reason,
      idempotencyKey: dto.idempotencyKey,
      actorRole: 'CUSTOMER',
      actorUserId: userId,
      requireActiveAccount: true,
    });
  }
}

