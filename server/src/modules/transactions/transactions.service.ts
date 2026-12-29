import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  normalizeReceiptHistoricalSender,
  resolveHistoricalSenderName,
  sanitizePresentationText,
} from '../../common/utils/historical-sender';
import {
  AccountType,
  ActivationStatus,
  LedgerEntryType,
  PendingTransferStatus,
  Prisma,
  TransactionStatus,
  TransactionType,
  TransferDestinationType,
  UserRole,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { AuthenticationService } from '../authentication/authentication.service';
import { NotificationsService } from '../notifications/notifications.service';

export const EXTERNAL_CLEARING_PHONE = 'SYSTEM_EXTERNAL_CLEARING';
export const EXTERNAL_CLEARING_ACCOUNT_NUMBER = 'EXT-CLEARING-ETB';

export interface MiniStatementEntry {
  direction: 'CREDIT' | 'DEBIT';
  amount: string;
  currency: string;
  counterpartyName: string;
  referenceNumber: string;
  transactionType: string;
  destinationType: TransferDestinationType;
  description: string | null;
  createdAt: Date;
}

export interface TransferDestinationInfo {
  destinationType: TransferDestinationType;
  isExternal: boolean;
  accountId: string | null;
  userId: string | null;
  accountHolderName: string | null;
  accountNumber: string;
  accountType: AccountType | null;
  currency: string;
}

export interface TransferFeeBreakdown {
  amount: Prisma.Decimal;
  serviceCharge: Prisma.Decimal;
  vat: Prisma.Decimal;
  disasterRecovery: Prisma.Decimal;
  totalDebit: Prisma.Decimal;
}

export interface TransferExecutionResult {
  transactionId: string;
  referenceNumber: string;
  receiptReference: string;
  status: TransactionStatus;
  destinationType: TransferDestinationType;
  isExternal: boolean;
  sourceOwnerName: string;
  sourceAccountLabel: string;
  sourceAccountNumber: string;
  recipientName: string;
  recipientAccountNumber: string;
  amount: string;
  serviceCharge: string;
  vat: string;
  disasterRecovery: string;
  totalDebit: string;
  currency: string;
  reason: string;
  completedAt: string;
  messageId: string;
  idempotentReplay: boolean;
}

interface LockedAccountRow {
  id: string;
  userId: string;
  accountNumber: string;
  accountType: AccountType;
  balance: Prisma.Decimal | string;
  currency: string;
  isActive: boolean;
}

export function formatDecimalMoney(
  value: Prisma.Decimal | string,
  currency = 'ETB',
): string {
  const fixed =
    typeof value === 'string'
      ? new Prisma.Decimal(value).toFixed(2)
      : value.toFixed(2);
  const [rawInt = '0', rawFrac = '00'] = fixed.split('.');
  const groupedInt = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${groupedInt}.${rawFrac}`;
}

function computeRecordedDisasterRecovery(
  totalDebit: Prisma.Decimal,
  amount: Prisma.Decimal,
  serviceCharge: Prisma.Decimal,
  vat: Prisma.Decimal,
): Prisma.Decimal {
  const diff = totalDebit.sub(amount).sub(serviceCharge).sub(vat);
  return diff.gt(0) ? diff : new Prisma.Decimal('0.00');
}

const DEFAULT_VAT_RATE = new Prisma.Decimal('0.15');
const DISASTER_RECOVERY_RATE = new Prisma.Decimal('0.05');
const SMALL_TRANSFER_FEE_EXEMPT_MAX = new Prisma.Decimal('50.00');
const MEDIUM_TRANSFER_TIER_MAX = new Prisma.Decimal('500.00');
const HIGH_TRANSFER_TIER_MAX = new Prisma.Decimal('5000.00');

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly accountsService: AccountsService,
    private readonly authenticationService: AuthenticationService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private resolveTieredServiceCharge(amount: Prisma.Decimal): Prisma.Decimal {
    if (amount.lte(SMALL_TRANSFER_FEE_EXEMPT_MAX)) {
      return new Prisma.Decimal('0.00');
    }
    if (amount.lte(MEDIUM_TRANSFER_TIER_MAX)) {
      return new Prisma.Decimal('0.50');
    }
    if (amount.lte(HIGH_TRANSFER_TIER_MAX)) {
      return new Prisma.Decimal('1.00');
    }
    return new Prisma.Decimal('2.00');
  }

  private getFeeConfig() {
    const serviceCharge = new Prisma.Decimal(
      this.configService.get<string>('app.transferServiceCharge') ?? '0.00',
    );
    const vatRate = new Prisma.Decimal(
      this.configService.get<string>('app.transferVatRate') ?? '0.00',
    );
    const maxAmount = new Prisma.Decimal(
      this.configService.get<string>('app.transferMaxAmount') ?? '100000.00',
    );
    const pendingTtlSeconds =
      this.configService.get<number>('app.pendingTransferTtlSeconds') ?? 120;

    return { serviceCharge, vatRate, maxAmount, pendingTtlSeconds };
  }

  private generateReference(prefix: 'CBE' | 'RCP'): string {
    return `${prefix}-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  async getMiniStatementForAccount(
    accountId: string,
    userId: string,
    limit = 5,
  ): Promise<{
    accountNumber: string;
    currency: string;
    entries: MiniStatementEntry[];
  }> {
    const account = await this.accountsService.getAccountForUser(accountId, userId);

    const rows = await this.prisma.transaction.findMany({
      where: {
        OR: [{ sourceAccountId: account.id }, { recipientAccountId: account.id }],
        status: { in: [TransactionStatus.SUCCESS, TransactionStatus.COMPLETED] },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        referenceNumber: true,
        senderName: true,
        sourceAccountId: true,
        amount: true,
        totalDebit: true,
        recipientName: true,
        transactionType: true,
        destinationType: true,
        description: true,
        reason: true,
        createdAt: true,
        adjustment: {
          select: { adjustmentType: true, actorRole: true },
        },
        ledgerEntries: {
          where: { accountId: account.id },
          select: { entryType: true },
          take: 1,
        },
      },
    });

    const entries: MiniStatementEntry[] = rows.map((row) => {
      const isAdjustment =
        row.transactionType === TransactionType.ADMIN_ADJUSTMENT ||
        row.transactionType === TransactionType.CUSTOMER_ADJUSTMENT;
      const direction: 'CREDIT' | 'DEBIT' = isAdjustment
        ? (row.adjustment?.adjustmentType ??
          row.ledgerEntries[0]?.entryType ??
          'CREDIT')
        : row.sourceAccountId === account.id
          ? 'DEBIT'
          : 'CREDIT';
      const isDebit = direction === 'DEBIT';
      const effectiveAmount =
        isDebit && row.totalDebit.gt(0) ? row.totalDebit : row.amount;
      const counterpartyName = isAdjustment
        ? row.adjustment?.actorRole === 'CUSTOMER' ||
          row.transactionType === TransactionType.CUSTOMER_ADJUSTMENT
          ? 'Settings Balance Update'
          : row.adjustment?.actorRole === 'SYSTEM'
            ? 'System Adjustment'
            : 'Administrator Adjustment'
        : isDebit
          ? row.recipientName
          : resolveHistoricalSenderName(row.senderName);

      return {
        direction,
        amount: effectiveAmount.toFixed(2),
        currency: account.currency,
        counterpartyName,
        referenceNumber: row.referenceNumber,
        transactionType: row.transactionType,
        destinationType: row.destinationType,
        description: sanitizePresentationText(row.reason ?? row.description),
        createdAt: row.createdAt,
      };
    });

    return {
      accountNumber: account.accountNumber,
      currency: account.currency,
      entries,
    };
  }

  /**
   * Ensures the single system-controlled external clearing account exists so
   * unregistered demo transfers produce balanced double-entry ledger records
   * without crediting any customer account.
   */
  async ensureExternalClearingAccountId(): Promise<string> {
    const existing = await this.prisma.account.findUnique({
      where: { accountNumber: EXTERNAL_CLEARING_ACCOUNT_NUMBER },
      select: { id: true, isActive: true },
    });
    if (existing) {
      if (!existing.isActive) {
        await this.prisma.account.update({
          where: { id: existing.id },
          data: { isActive: true },
        });
      }
      return existing.id;
    }

    const clearingUser = await this.prisma.user.upsert({
      where: { phoneNumber: EXTERNAL_CLEARING_PHONE },
      update: {
        role: UserRole.SYSTEM_CLEARING,
        activationStatus: ActivationStatus.ACTIVATED,
      },
      create: {
        fullName: 'Settlement Ledger',
        phoneNumber: EXTERNAL_CLEARING_PHONE,
        role: UserRole.SYSTEM_CLEARING,
        activationStatus: ActivationStatus.ACTIVATED,
      },
    });

    const clearingAccount = await this.prisma.account.upsert({
      where: { accountNumber: EXTERNAL_CLEARING_ACCOUNT_NUMBER },
      update: {
        userId: clearingUser.id,
        accountType: AccountType.EXTERNAL_CLEARING,
        isActive: true,
      },
      create: {
        userId: clearingUser.id,
        accountNumber: EXTERNAL_CLEARING_ACCOUNT_NUMBER,
        accountType: AccountType.EXTERNAL_CLEARING,
        balance: '0.00',
        currency: 'ETB',
        isActive: true,
      },
      select: { id: true },
    });

    return clearingAccount.id;
  }

  async resolveTransferDestination(
    rawTarget: string,
    excludeAccountId?: string,
    callerUserId?: string,
  ): Promise<TransferDestinationInfo> {
    const trimmed = rawTarget.trim();
    const isAccountNumber = /^\d{13}$/.test(trimmed);
    const isPhoneNumber = /^0[79]\d{8}$/.test(trimmed);

    if (!isAccountNumber && !isPhoneNumber) {
      throw new BadRequestException(
        'Invalid Phone OR account number. Enter a 13-digit CBE account or 09XXXXXXXX / 07XXXXXXXX mobile number.',
      );
    }

    if (isAccountNumber) {
      const account = await this.prisma.account.findUnique({
        where: { accountNumber: trimmed },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              role: true,
              activationStatus: true,
            },
          },
        },
      });

      if (!account) {
        const beneficiary = callerUserId
          ? await this.prisma.beneficiary.findFirst({
              where: {
                userId: callerUserId,
                accountNumber: trimmed,
              },
              select: { fullName: true },
            })
          : null;

        return {
          destinationType: TransferDestinationType.EXTERNAL_DEMO,
          isExternal: true,
          accountId: null,
          userId: null,
          accountHolderName: beneficiary?.fullName ?? null,
          accountNumber: trimmed,
          accountType: null,
          currency: 'ETB',
        };
      }

      if (
        account.accountType === AccountType.EXTERNAL_CLEARING ||
        account.user.role === UserRole.SYSTEM_CLEARING ||
        !account.isActive ||
        account.user.activationStatus !== ActivationStatus.ACTIVATED
      ) {
        throw new BadRequestException(
          'Recipient account is not eligible for transfers.',
        );
      }

      if (excludeAccountId && account.id === excludeAccountId) {
        throw new BadRequestException(
          'Source and recipient accounts cannot be the same.',
        );
      }

      return {
        destinationType: TransferDestinationType.REGISTERED,
        isExternal: false,
        accountId: account.id,
        userId: account.user.id,
        accountHolderName: account.user.fullName,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        currency: account.currency,
      };
    }

    const recipientUser = await this.prisma.user.findUnique({
      where: { phoneNumber: trimmed },
      select: {
        id: true,
        fullName: true,
        role: true,
        activationStatus: true,
        accounts: {
          where: {
            isActive: true,
            accountType: { not: AccountType.EXTERNAL_CLEARING },
          },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            userId: true,
            accountNumber: true,
            accountType: true,
            currency: true,
            isActive: true,
          },
        },
      },
    });

    if (!recipientUser) {
      return {
        destinationType: TransferDestinationType.EXTERNAL_DEMO,
        isExternal: true,
        accountId: null,
        userId: null,
        accountHolderName: null,
        accountNumber: trimmed,
        accountType: null,
        currency: 'ETB',
      };
    }

    if (
      recipientUser.role !== UserRole.DEMO_USER ||
      recipientUser.activationStatus !== ActivationStatus.ACTIVATED ||
      recipientUser.accounts.length === 0
    ) {
      throw new BadRequestException(
        'Recipient account is not eligible for transfers.',
      );
    }

    const candidates = recipientUser.accounts.filter(
      (acc) => !excludeAccountId || acc.id !== excludeAccountId,
    );
    if (candidates.length > 1) {
      throw new BadRequestException(
        'Multiple accounts are linked to this mobile number. Please enter the 13-digit account number.',
      );
    }

    const chosen = candidates[0] ?? recipientUser.accounts[0];
    if (!chosen) {
      throw new BadRequestException(
        'Recipient account is not eligible for transfers.',
      );
    }

    if (excludeAccountId && chosen.id === excludeAccountId) {
      throw new BadRequestException(
        'Source and recipient accounts cannot be the same.',
      );
    }

    return {
      destinationType: TransferDestinationType.REGISTERED,
      isExternal: false,
      accountId: chosen.id,
      userId: recipientUser.id,
      accountHolderName: recipientUser.fullName,
      accountNumber: chosen.accountNumber,
      accountType: chosen.accountType,
      currency: chosen.currency,
    };
  }

  validateRecipientNameInput(rawEnteredName: string): string {
    const enteredNormalized = rawEnteredName.trim().replace(/\s+/g, ' ');
    if (!enteredNormalized) {
      throw new BadRequestException('Recipient full name is required.');
    }
    if (/[\x00-\x1F\x7F]/.test(enteredNormalized)) {
      throw new BadRequestException(
        'Recipient full name contains invalid characters.',
      );
    }
    if (enteredNormalized.length < 2 || enteredNormalized.length > 80) {
      throw new BadRequestException(
        'Recipient full name must be between 2 and 80 characters.',
      );
    }
    return enteredNormalized;
  }

  validateAmountAndCalculateFees(rawAmount: string): TransferFeeBreakdown {
    const trimmed = rawAmount.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      throw new BadRequestException(
        'Enter a valid positive amount with up to 2 decimal places.',
      );
    }

    const amount = new Prisma.Decimal(trimmed);
    if (amount.lte(0)) {
      throw new BadRequestException('Transfer amount must be greater than zero.');
    }

    const {
      serviceCharge: envServiceCharge,
      vatRate: envVatRate,
      maxAmount,
    } = this.getFeeConfig();
    if (amount.gt(maxAmount)) {
      throw new BadRequestException(
        `Transfer amount exceeds maximum limit of ${formatDecimalMoney(maxAmount)}.`,
      );
    }

    const serviceCharge = envServiceCharge.gt(0)
      ? envServiceCharge
      : this.resolveTieredServiceCharge(amount);
    const effectiveVatRate = envServiceCharge.gt(0)
      ? envVatRate
      : envVatRate.gt(0)
        ? envVatRate
        : DEFAULT_VAT_RATE;

    const vat = serviceCharge
      .mul(effectiveVatRate)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const disasterRecovery = serviceCharge
      .mul(DISASTER_RECOVERY_RATE)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const totalDebit = amount.add(serviceCharge).add(vat).add(disasterRecovery);

    return {
      amount,
      serviceCharge,
      vat,
      disasterRecovery,
      totalDebit,
    };
  }

  validateReason(rawReason: string): string {
    const trimmed = rawReason.trim();
    if (!trimmed) {
      throw new BadRequestException('Transfer reason is required.');
    }
    if (/[\x00-\x1F\x7F]/.test(trimmed)) {
      throw new BadRequestException(
        'Transfer reason contains invalid characters.',
      );
    }
    if (trimmed.length > 100) {
      throw new BadRequestException(
        'Transfer reason must not exceed 100 characters.',
      );
    }
    return trimmed;
  }

  async createPendingTransfer(params: {
    userId: string;
    ussdSessionId?: string;
    sourceAccountId: string;
    recipientAccountNumber: string;
    enteredRecipientName?: string;
    amount: string;
    reason: string;
  }) {
    const sourceAccount = await this.accountsService.getAccountForUser(
      params.sourceAccountId,
      params.userId,
    );

    if (!sourceAccount.isActive) {
      throw new BadRequestException('Selected source account is inactive.');
    }

    const destination = await this.resolveTransferDestination(
      params.recipientAccountNumber,
      sourceAccount.id,
      params.userId,
    );
    const resolvedFallbackName =
      destination.accountHolderName?.trim() || `Account ${destination.accountNumber}`;
    const cleanRecipientName = params.enteredRecipientName?.trim()
      ? this.validateRecipientNameInput(params.enteredRecipientName)
      : this.validateRecipientNameInput(resolvedFallbackName);

    const fees = this.validateAmountAndCalculateFees(params.amount);
    const cleanReason = this.validateReason(params.reason);

    if (new Prisma.Decimal(sourceAccount.balance).lt(fees.totalDebit)) {
      throw new BadRequestException(
        `Insufficient balance. Available: ${formatDecimalMoney(
          sourceAccount.balance,
          sourceAccount.currency,
        )}.`,
      );
    }

    const { pendingTtlSeconds } = this.getFeeConfig();
    const expiresAt = new Date(Date.now() + pendingTtlSeconds * 1000);
    const idempotencyKey = randomUUID();

    return this.prisma.pendingTransfer.create({
      data: {
        userId: params.userId,
        ussdSessionId: params.ussdSessionId ?? null,
        sourceAccountId: sourceAccount.id,
        destinationType: destination.destinationType,
        recipientUserId: destination.userId,
        recipientAccountId: destination.accountId,
        recipientAccountNumber: destination.accountNumber,
        recipientName: cleanRecipientName,
        verifiedRecipientName: null,
        recipientVerificationStatus: null,
        recipientVerifiedAt: null,
        amount: fees.amount,
        serviceCharge: fees.serviceCharge,
        vat: fees.vat,
        totalDebit: fees.totalDebit,
        currency: sourceAccount.currency,
        reason: cleanReason,
        idempotencyKey,
        status: PendingTransferStatus.PENDING,
        expiresAt,
      },
      include: {
        sourceAccount: {
          select: { accountNumber: true, accountType: true, currency: true },
        },
        recipientAccount: {
          select: {
            accountNumber: true,
            accountType: true,
          },
        },
      },
    });
  }

  async cancelPendingTransfer(pendingTransferId: string, userId: string) {
    const existing = await this.prisma.pendingTransfer.findUnique({
      where: { id: pendingTransferId },
      select: { id: true, userId: true, status: true },
    });

    if (!existing) {
      return null;
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('Access denied to pending transfer');
    }

    if (existing.status !== PendingTransferStatus.PENDING) {
      return existing;
    }

    return this.prisma.pendingTransfer.update({
      where: { id: existing.id },
      data: { status: PendingTransferStatus.CANCELLED },
    });
  }

  private async buildResultFromCommittedTransaction(
    transactionId: string,
    idempotentReplay: boolean,
  ): Promise<TransferExecutionResult> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        sourceAccount: {
          select: {
            accountNumber: true,
            accountType: true,
            user: { select: { fullName: true } },
          },
        },
        receipt: {
          select: { receiptReference: true, receiptData: true },
        },
        messages: {
          select: { id: true },
          take: 1,
        },
      },
    });

    if (!tx || !tx.receipt) {
      throw new NotFoundException('Committed transaction receipt not found');
    }

    const typeLabel =
      tx.sourceAccount.accountType === AccountType.CURRENT
        ? 'Current Account'
        : 'Saving Account';
    const receiptObj =
      tx.receipt.receiptData &&
      typeof tx.receipt.receiptData === 'object' &&
      !Array.isArray(tx.receipt.receiptData)
        ? (tx.receipt.receiptData as Record<string, unknown>)
        : {};
    const receiptOwnerName =
      typeof receiptObj.fromOwnerName === 'string' &&
      receiptObj.fromOwnerName.trim()
        ? receiptObj.fromOwnerName.trim()
        : null;

    return {
      transactionId: tx.id,
      referenceNumber: tx.referenceNumber,
      receiptReference: tx.receipt.receiptReference,
      status: tx.status,
      destinationType: tx.destinationType,
      isExternal: tx.destinationType === TransferDestinationType.EXTERNAL_DEMO,
      sourceOwnerName: resolveHistoricalSenderName(
        tx.senderName ?? receiptOwnerName,
      ),
      sourceAccountLabel: `${typeLabel}-${tx.sourceAccount.accountNumber.slice(-4)}`,
      sourceAccountNumber: tx.sourceAccount.accountNumber,
      recipientName: tx.recipientName,
      recipientAccountNumber: tx.recipientAccountNumber ?? '',
      amount: tx.amount.toFixed(2),
      serviceCharge: tx.serviceCharge.toFixed(2),
      vat: tx.vat.toFixed(2),
      disasterRecovery: computeRecordedDisasterRecovery(
        tx.totalDebit,
        tx.amount,
        tx.serviceCharge,
        tx.vat,
      ).toFixed(2),
      totalDebit: tx.totalDebit.toFixed(2),
      currency: tx.currency,
      reason: tx.reason ?? tx.description ?? '',
      completedAt: (tx.completedAt ?? tx.createdAt).toISOString(),
      messageId: tx.messages[0]?.id ?? '',
      idempotentReplay,
    };
  }

  async executeTransfer(params: {
    userId: string;
    pendingTransferId: string;
    idempotencyKey: string;
    pin: string;
  }): Promise<TransferExecutionResult> {
    // 1. Validate idempotency key binding and pending transfer ownership
    const byKey = await this.prisma.pendingTransfer.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });

    if (byKey) {
      if (byKey.userId !== params.userId) {
        throw new ForbiddenException('Access denied to pending transfer');
      }
      if (byKey.id !== params.pendingTransferId) {
        throw new ConflictException(
          'Idempotency key cannot be reused for a different transfer.',
        );
      }
    }

    const pending =
      byKey ??
      (await this.prisma.pendingTransfer.findUnique({
        where: { id: params.pendingTransferId },
      }));

    if (!pending) {
      throw new NotFoundException('Pending transfer not found.');
    }

    if (pending.userId !== params.userId) {
      throw new ForbiddenException('Access denied to pending transfer');
    }

    if (pending.idempotencyKey !== params.idempotencyKey) {
      throw new ConflictException(
        'Idempotency key does not match the pending transfer.',
      );
    }

    // 2. Verify banking PIN before executing or replaying committed receipt
    await this.authenticationService.verifyBankingPinForUser(
      params.userId,
      params.pin,
    );

    const recipientNameDisplay = (
      pending.recipientName ??
      pending.verifiedRecipientName ??
      ''
    )
      .trim()
      .replace(/\s+/g, ' ');
    if (!recipientNameDisplay) {
      throw new BadRequestException('Recipient full name is missing.');
    }

    // 3. Idempotent replay if already confirmed
    if (
      pending.status === PendingTransferStatus.CONFIRMED &&
      pending.transactionId
    ) {
      return this.buildResultFromCommittedTransaction(
        pending.transactionId,
        true,
      );
    }

    if (pending.status === PendingTransferStatus.CANCELLED) {
      throw new GoneException('Pending transfer has been cancelled.');
    }

    if (pending.status === PendingTransferStatus.FAILED) {
      throw new ConflictException('Pending transfer failed and cannot be re-executed.');
    }

    const now = new Date();
    if (
      pending.status === PendingTransferStatus.EXPIRED ||
      pending.expiresAt.getTime() <= now.getTime()
    ) {
      if (pending.status === PendingTransferStatus.PENDING) {
        await this.prisma.pendingTransfer.update({
          where: { id: pending.id },
          data: { status: PendingTransferStatus.EXPIRED },
        });
      }
      throw new GoneException('Pending transfer has expired.');
    }

    const isExternal =
      pending.destinationType === TransferDestinationType.EXTERNAL_DEMO ||
      !pending.recipientAccountId;

    const creditAccountId = isExternal
      ? await this.ensureExternalClearingAccountId()
      : pending.recipientAccountId!;

    // 4. Atomic execution inside a single PostgreSQL ACID transaction
    const txId = await this.prisma.$transaction(async (tx) => {
      // Atomic status claim: PENDING -> PROCESSING
      const claimed = await tx.pendingTransfer.updateMany({
        where: {
          id: pending.id,
          userId: params.userId,
          idempotencyKey: params.idempotencyKey,
          status: PendingTransferStatus.PENDING,
        },
        data: { status: PendingTransferStatus.PROCESSING },
      });

      if (claimed.count !== 1) {
        const latest = await tx.pendingTransfer.findUnique({
          where: { id: pending.id },
        });
        if (
          latest?.status === PendingTransferStatus.CONFIRMED &&
          latest.transactionId
        ) {
          return { transactionId: latest.transactionId, replay: true };
        }
        throw new ConflictException(
          'Transfer is already being processed or completed.',
        );
      }

      if (pending.sourceAccountId === creditAccountId) {
        throw new BadRequestException(
          'Source and recipient accounts cannot be the same.',
        );
      }

      // Deterministic row-level locking on both source and destination/clearing accounts
      const orderedIds = [pending.sourceAccountId, creditAccountId].sort();
      const lockedAccounts = await tx.$queryRaw<LockedAccountRow[]>`
        SELECT id, "userId", "accountNumber", "accountType", balance, currency, "isActive"
        FROM accounts
        WHERE id IN (${Prisma.join(orderedIds)})
        ORDER BY id ASC
        FOR UPDATE
      `;

      const sourceAccount = lockedAccounts.find(
        (a) => a.id === pending.sourceAccountId,
      );
      const targetAccount = lockedAccounts.find((a) => a.id === creditAccountId);

      if (!sourceAccount || sourceAccount.userId !== params.userId) {
        throw new ForbiddenException('Source account ownership check failed.');
      }

      if (!sourceAccount.isActive) {
        throw new BadRequestException('Source account is inactive.');
      }

      if (!targetAccount || !targetAccount.isActive) {
        throw new BadRequestException('Destination account is inactive.');
      }

      if (!isExternal) {
        if (targetAccount.accountType === AccountType.EXTERNAL_CLEARING) {
          throw new BadRequestException(
            'Recipient account is not eligible for transfers.',
          );
        }
        const recipientUser = await tx.user.findUnique({
          where: { id: targetAccount.userId },
          select: { id: true, activationStatus: true },
        });
        if (
          !recipientUser ||
          recipientUser.activationStatus !== ActivationStatus.ACTIVATED
        ) {
          throw new BadRequestException(
            'Recipient account is not eligible for transfers.',
          );
        }
      }

      const sourceUser = await tx.user.findUnique({
        where: { id: sourceAccount.userId },
        select: { fullName: true },
      });

      const currentBalance = new Prisma.Decimal(sourceAccount.balance);
      if (currentBalance.lt(pending.totalDebit)) {
        throw new BadRequestException('Insufficient balance.');
      }

      // Conditional atomic debit on source account
      const debitResult = await tx.account.updateMany({
        where: {
          id: sourceAccount.id,
          userId: params.userId,
          isActive: true,
          balance: { gte: pending.totalDebit },
        },
        data: {
          balance: { decrement: pending.totalDebit },
        },
      });

      if (debitResult.count !== 1) {
        throw new BadRequestException('Insufficient balance.');
      }

      // Credit registered recipient OR system external clearing account by principal
      await tx.account.update({
        where: { id: targetAccount.id },
        data: {
          balance: { increment: pending.amount },
        },
      });

      const completedAt = new Date();
      const referenceNumber = this.generateReference('CBE');
      const receiptReference = this.generateReference('RCP');
      const targetAccountNumber = isExternal
        ? pending.recipientAccountNumber ?? ''
        : targetAccount.accountNumber;
      const remainingSourceBalance = currentBalance.sub(pending.totalDebit);

      const senderSnapshot = sourceUser?.fullName ?? 'Account Holder';

      const createdTx = await tx.transaction.create({
        data: {
          referenceNumber,
          idempotencyKey: params.idempotencyKey,
          senderUserId: params.userId,
          senderName: senderSnapshot,
          recipientUserId: isExternal ? null : targetAccount.userId,
          sourceAccountId: sourceAccount.id,
          recipientAccountId: isExternal ? null : targetAccount.id,
          recipientAccountNumber: targetAccountNumber,
          recipientName: recipientNameDisplay,
          destinationType: isExternal
            ? TransferDestinationType.EXTERNAL_DEMO
            : TransferDestinationType.REGISTERED,
          amount: pending.amount,
          serviceCharge: pending.serviceCharge,
          vat: pending.vat,
          totalDebit: pending.totalDebit,
          currency: pending.currency,
          transactionType: TransactionType.CBE_TRANSFER,
          reason: pending.reason,
          description: pending.reason,
          status: TransactionStatus.SUCCESS,
          completedAt,
        },
      });

      // Immutable debit & credit ledger entries (source DEBIT, registered/clearing CREDIT)
      await tx.ledgerEntry.createMany({
        data: [
          {
            transactionId: createdTx.id,
            accountId: sourceAccount.id,
            entryType: LedgerEntryType.DEBIT,
            amount: pending.totalDebit,
            currency: pending.currency,
          },
          {
            transactionId: createdTx.id,
            accountId: targetAccount.id,
            entryType: LedgerEntryType.CREDIT,
            amount: pending.amount,
            currency: pending.currency,
          },
        ],
      });

      const sourceTypeLabel =
        sourceAccount.accountType === AccountType.CURRENT
          ? 'Current Account'
          : 'Saving Account';

      await tx.receipt.create({
        data: {
          transactionId: createdTx.id,
          receiptReference,
          receiptData: {
            destinationType: isExternal
              ? TransferDestinationType.EXTERNAL_DEMO
              : TransferDestinationType.REGISTERED,
            isExternalRecipient: isExternal,
            referenceNumber,
            receiptReference,
            date: completedAt.toISOString(),
            fromOwnerName: senderSnapshot,
            fromAccountLabel: `${sourceTypeLabel}-${sourceAccount.accountNumber.slice(-4)}`,
            fromAccountNumber: sourceAccount.accountNumber,
            toRecipientName: recipientNameDisplay,
            toAccountNumber: targetAccountNumber,
            amount: pending.amount.toFixed(2),
            serviceCharge: pending.serviceCharge.toFixed(2),
            vat: pending.vat.toFixed(2),
            disasterRecovery: computeRecordedDisasterRecovery(
              pending.totalDebit,
              pending.amount,
              pending.serviceCharge,
              pending.vat,
            ).toFixed(2),
            totalDebit: pending.totalDebit.toFixed(2),
            currency: pending.currency,
            reason: pending.reason,
            status: 'Successful',
          },
        },
      });

      const disasterRecoveryDecimal = computeRecordedDisasterRecovery(
        pending.totalDebit,
        pending.amount,
        pending.serviceCharge,
        pending.vat,
      ).toFixed(2);

      const smsBody = this.notificationsService.buildTransferNotificationBody({
        sourceOwnerName: senderSnapshot,
        sourceAccountNumber: sourceAccount.accountNumber,
        amountFormatted: formatDecimalMoney(pending.amount, pending.currency),
        recipientName: recipientNameDisplay,
        recipientAccountNumber: targetAccountNumber,
        serviceChargeFormatted: formatDecimalMoney(
          pending.serviceCharge,
          pending.currency,
        ),
        vatFormatted: formatDecimalMoney(pending.vat, pending.currency),
        disasterRecoveryDecimal,
        totalDebitFormatted: formatDecimalMoney(
          pending.totalDebit,
          pending.currency,
        ),
        currentBalanceFormatted: formatDecimalMoney(
          remainingSourceBalance,
          pending.currency,
        ),
        isExternal,
        referenceNumber,
        receiptReference,
        timestamp: completedAt,
      });

      await tx.message.create({
        data: {
          userId: params.userId,
          transactionId: createdTx.id,
          sender: 'CBE',
          messageBody: smsBody,
          messageType: 'TRANSFER_NOTIFICATION',
          isRead: false,
        },
      });

      await tx.pendingTransfer.update({
        where: { id: pending.id },
        data: {
          status: PendingTransferStatus.CONFIRMED,
          transactionId: createdTx.id,
        },
      });

      return { transactionId: createdTx.id, replay: false };
    });

    return this.buildResultFromCommittedTransaction(txId.transactionId, txId.replay);
  }

  async listUserTransactions(userId: string) {
    const rows = await this.prisma.transaction.findMany({
      where: {
        OR: [
          { senderUserId: userId },
          { recipientUserId: userId },
          { sourceAccount: { userId } },
          { recipientAccount: { userId } },
        ],
        status: { in: [TransactionStatus.SUCCESS, TransactionStatus.COMPLETED] },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        referenceNumber: true,
        senderUserId: true,
        senderName: true,
        recipientUserId: true,
        recipientName: true,
        recipientAccountNumber: true,
        amount: true,
        serviceCharge: true,
        vat: true,
        totalDebit: true,
        currency: true,
        transactionType: true,
        destinationType: true,
        reason: true,
        description: true,
        status: true,
        createdAt: true,
        completedAt: true,
        sourceAccount: {
          select: { userId: true, accountNumber: true },
        },
        receipt: {
          select: { receiptReference: true },
        },
        adjustment: {
          select: { adjustmentType: true, actorRole: true },
        },
        ledgerEntries: {
          where: { account: { userId } },
          select: { entryType: true },
          take: 1,
        },
      },
    });

    return rows.map((row) => {
      const isAdjustment =
        row.transactionType === TransactionType.ADMIN_ADJUSTMENT ||
        row.transactionType === TransactionType.CUSTOMER_ADJUSTMENT;
      const direction: 'CREDIT' | 'DEBIT' = isAdjustment
        ? (row.adjustment?.adjustmentType ??
          row.ledgerEntries[0]?.entryType ??
          'CREDIT')
        : row.senderUserId === userId || row.sourceAccount.userId === userId
          ? 'DEBIT'
          : 'CREDIT';
      const isOutgoing = direction === 'DEBIT';
      const counterpartyName = isAdjustment
        ? row.adjustment?.actorRole === 'CUSTOMER' ||
          row.transactionType === TransactionType.CUSTOMER_ADJUSTMENT
          ? 'Settings Balance Update'
          : row.adjustment?.actorRole === 'SYSTEM'
            ? 'System Adjustment'
            : 'Administrator Adjustment'
        : isOutgoing
          ? row.recipientName
          : resolveHistoricalSenderName(row.senderName);

      return {
        id: row.id,
        referenceNumber: row.referenceNumber,
        receiptReference: row.receipt?.receiptReference ?? null,
        direction,
        transactionType: row.transactionType,
        adjustmentActorRole: row.adjustment?.actorRole ?? null,
        senderName: resolveHistoricalSenderName(row.senderName),
        counterpartyName,
        destinationType: row.destinationType,
        isExternal: row.destinationType === TransferDestinationType.EXTERNAL_DEMO,
        sourceAccountNumber: isOutgoing ? row.sourceAccount.accountNumber : null,
        recipientAccountNumber: isOutgoing ? row.recipientAccountNumber : null,
        amount: row.amount.toFixed(2),
        serviceCharge: row.serviceCharge.toFixed(2),
        vat: row.vat.toFixed(2),
        disasterRecovery: computeRecordedDisasterRecovery(
          row.totalDebit,
          row.amount,
          row.serviceCharge,
          row.vat,
        ).toFixed(2),
        totalDebit: row.totalDebit.toFixed(2),
        currency: row.currency,
        reason: row.reason,
        description: sanitizePresentationText(row.description),
        status: row.status,
        createdAt: row.createdAt,
        completedAt: row.completedAt,
      };
    });
  }

  async getReceiptForUser(transactionId: string, userId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        sourceAccount: { select: { userId: true } },
        recipientAccount: { select: { userId: true } },
        receipt: true,
      },
    });

    if (!tx || !tx.receipt) {
      throw new NotFoundException('Transaction receipt not found');
    }

    const isOwner =
      tx.senderUserId === userId ||
      tx.recipientUserId === userId ||
      tx.sourceAccount.userId === userId ||
      tx.recipientAccount?.userId === userId;

    if (!isOwner) {
      throw new ForbiddenException(
        'Access denied to receipt owned by another user',
      );
    }

    return {
      transactionId: tx.id,
      referenceNumber: tx.referenceNumber,
      receiptReference: tx.receipt.receiptReference,
      receiptData: normalizeReceiptHistoricalSender(
        tx.receipt.receiptData,
        tx.senderName,
      ),
      createdAt: tx.receipt.createdAt,
    };
  }
}
