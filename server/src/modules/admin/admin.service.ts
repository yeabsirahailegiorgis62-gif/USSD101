import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccessRequestStatus,
  AccountType,
  ActivationStatus,
  Prisma,
  TransactionStatus,
  TransactionType,
  UserRole,
} from '@prisma/client';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  normalizeReceiptHistoricalSender,
  resolveHistoricalSenderName,
  sanitizePresentationText,
} from '../../common/utils/historical-sender';
import {
  normalizeNotificationBody,
  normalizeNotificationSender,
} from '../notifications/notifications.service';
import { AccountsService } from '../accounts/accounts.service';
import { ActivationService } from '../activation/activation.service';
import { AdminAuditService } from './admin-audit.service';
import {
  AccountAdjustmentDto,
  AdminAccessRequestListQueryDto,
  AdminAccountListQueryDto,
  AdminActivationListQueryDto,
  AdminGenerateActivationDto,
  AdminMessageListQueryDto,
  AdminRevokeActivationDto,
  AdminTransactionListQueryDto,
  ApproveAccessRequestDto,
  CustomerListQueryDto,
  RejectAccessRequestDto,
  UpdateCustomerStatusDto,
} from './dto/admin.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activationService: ActivationService,
    private readonly accountsService: AccountsService,
    private readonly auditService: AdminAuditService,
  ) {}

  private async getAdminIdentifier(adminUserId: string): Promise<string> {
    const admin = await this.prisma.user.findUnique({
      where: { id: adminUserId },
      select: { email: true, phoneNumber: true },
    });
    return admin?.email ?? admin?.phoneNumber ?? adminUserId;
  }

  private buildPagination(page: number, limit: number, total: number) {
    return {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private async allocateUniquePhoneNumber(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const candidate = `09${String(randomInt(10_000_000, 100_000_000))}`;
      const exists = await tx.user.findUnique({
        where: { phoneNumber: candidate },
        select: { id: true },
      });
      if (!exists) {
        return candidate;
      }
    }
    throw new ConflictException('Unable to allocate unique customer mobile number');
  }

  private async allocateUniqueAccountNumber(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const suffix = String(randomInt(0, 1_000_000_000)).padStart(9, '0');
      const candidate = `1000${suffix}`;
      const exists = await tx.account.findUnique({
        where: { accountNumber: candidate },
        select: { id: true },
      });
      if (!exists) {
        return candidate;
      }
    }
    throw new ConflictException('Unable to allocate unique customer account number');
  }

  async getDashboardStats() {
    const [
      totalCustomers,
      activeCustomers,
      inactiveCustomers,
      totalAccounts,
      transferAgg,
      recentTransactions,
      recentActivations,
      recentMessages,
      pendingAccessRequests,
      recentAccessRequests,
    ] = await Promise.all([
      this.prisma.user.count({ where: { role: UserRole.DEMO_USER } }),
      this.prisma.user.count({
        where: {
          role: UserRole.DEMO_USER,
          activationStatus: ActivationStatus.ACTIVATED,
        },
      }),
      this.prisma.user.count({
        where: {
          role: UserRole.DEMO_USER,
          activationStatus: { not: ActivationStatus.ACTIVATED },
        },
      }),
      this.prisma.account.count({
        where: { accountType: { not: AccountType.EXTERNAL_CLEARING } },
      }),
      this.prisma.transaction.aggregate({
        where: {
          transactionType: TransactionType.CBE_TRANSFER,
          status: { in: [TransactionStatus.SUCCESS, TransactionStatus.COMPLETED] },
        },
        _count: { id: true },
        _sum: { amount: true },
      }),
      this.prisma.transaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          referenceNumber: true,
          senderName: true,
          recipientName: true,
          recipientAccountNumber: true,
          amount: true,
          totalDebit: true,
          currency: true,
          transactionType: true,
          destinationType: true,
          status: true,
          createdAt: true,
          sourceAccount: { select: { accountNumber: true } },
          adjustment: { select: { adjustmentType: true, actorRole: true } },
        },
      }),
      this.prisma.activation.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          status: true,
          expiresAt: true,
          activatedAt: true,
          revokedAt: true,
          createdAt: true,
          user: { select: { id: true, fullName: true, phoneNumber: true } },
        },
      }),
      this.prisma.message.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          sender: true,
          messageBody: true,
          messageType: true,
          isRead: true,
          createdAt: true,
          user: { select: { id: true, fullName: true, phoneNumber: true } },
          transaction: { select: { referenceNumber: true } },
        },
      }),
      this.prisma.accessRequest.count({
        where: { status: AccessRequestStatus.PENDING },
      }),
      this.prisma.accessRequest.findMany({
        where: { status: AccessRequestStatus.PENDING },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          email: true,
          fullName: true,
          phoneNumber: true,
          installationId: true,
          status: true,
          createdAt: true,
        },
      }),
    ]);

    const totalTransferValue = (
      transferAgg._sum.amount ?? new Prisma.Decimal('0.00')
    ).toFixed(2);

    return {
      isSimulatedData: true,
      metrics: {
        totalCustomers,
        activeCustomers,
        inactiveCustomers,
        totalAccounts,
        totalSuccessfulTransfers: transferAgg._count.id,
        totalTransferValue,
        pendingAccessRequests,
        currency: 'ETB',
      },
      recentTransactions: recentTransactions.map((tx) => ({
        ...tx,
        amount: tx.amount.toFixed(2),
        totalDebit: tx.totalDebit.toFixed(2),
        senderName: resolveHistoricalSenderName(tx.senderName),
        adjustmentActorRole: tx.adjustment?.actorRole ?? null,
        adjustmentType: tx.adjustment?.adjustmentType ?? null,
      })),
      recentActivations,
      recentMessages: recentMessages.map((msg) => ({
        ...msg,
        sender: normalizeNotificationSender(msg.sender),
        messageBody: normalizeNotificationBody(msg.messageBody),
        referenceNumber: msg.transaction?.referenceNumber ?? null,
      })),
      recentAccessRequests,
    };
  }

  async listCustomers(query: CustomerListQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.UserWhereInput = {
      role: UserRole.DEMO_USER,
      ...(query.status
        ? { activationStatus: query.status as ActivationStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { phoneNumber: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          fullName: true,
          phoneNumber: true,
          email: true,
          activationStatus: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              accounts: true,
              sentTransactions: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: users,
      pagination: this.buildPagination(page, limit, total),
    };
  }

  async getCustomerDetail(customerId: string) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        fullName: true,
        phoneNumber: true,
        email: true,
        role: true,
        activationStatus: true,
        failedPinAttempts: true,
        lockedUntil: true,
        createdAt: true,
        updatedAt: true,
        accounts: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            accountNumber: true,
            accountType: true,
            balance: true,
            currency: true,
            isActive: true,
            createdAt: true,
          },
        },
        activations: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            status: true,
            expiresAt: true,
            usedAt: true,
            activatedAt: true,
            revokedAt: true,
            revokedReason: true,
            installationId: true,
            createdAt: true,
          },
        },
      },
    });

    if (!customer || customer.role !== UserRole.DEMO_USER) {
      throw new NotFoundException('Customer not found');
    }

    const [transactions, messages] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          OR: [
            { senderUserId: customer.id },
            { recipientUserId: customer.id },
            { sourceAccount: { userId: customer.id } },
            { recipientAccount: { userId: customer.id } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          referenceNumber: true,
          senderName: true,
          recipientName: true,
          recipientAccountNumber: true,
          amount: true,
          totalDebit: true,
          currency: true,
          transactionType: true,
          destinationType: true,
          status: true,
          reason: true,
          createdAt: true,
          senderUserId: true,
          sourceAccount: { select: { accountNumber: true, userId: true } },
          adjustment: { select: { adjustmentType: true, actorRole: true } },
          ledgerEntries: {
            where: { account: { userId: customer.id } },
            select: { entryType: true },
            take: 1,
          },
        },
      }),
      this.prisma.message.findMany({
        where: { userId: customer.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          sender: true,
          messageBody: true,
          messageType: true,
          isRead: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      ...customer,
      accounts: customer.accounts.map((acc) => ({
        ...acc,
        balance: acc.balance.toFixed(2),
      })),
      transactions: transactions.map((tx) => {
        const isAdjustment =
          tx.transactionType === TransactionType.ADMIN_ADJUSTMENT ||
          tx.transactionType === TransactionType.CUSTOMER_ADJUSTMENT;
        const direction: 'DEBIT' | 'CREDIT' = isAdjustment
          ? (tx.adjustment?.adjustmentType ??
            tx.ledgerEntries[0]?.entryType ??
            'CREDIT')
          : tx.senderUserId === customer.id ||
              tx.sourceAccount.userId === customer.id
            ? 'DEBIT'
            : 'CREDIT';

        return {
          id: tx.id,
          referenceNumber: tx.referenceNumber,
          direction,
          sourceAccountNumber: tx.sourceAccount.accountNumber,
          senderName: resolveHistoricalSenderName(tx.senderName),
          recipientName: tx.recipientName,
          recipientAccountNumber: tx.recipientAccountNumber,
          amount: tx.amount.toFixed(2),
          totalDebit: tx.totalDebit.toFixed(2),
          currency: tx.currency,
          transactionType: tx.transactionType,
          adjustmentActorRole: tx.adjustment?.actorRole ?? null,
          status: tx.status,
          reason: tx.reason,
          createdAt: tx.createdAt,
        };
      }),
      messages,
    };
  }

  async updateCustomerStatus(
    customerId: string,
    dto: UpdateCustomerStatusDto,
    adminUserId: string,
  ) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        fullName: true,
        phoneNumber: true,
        email: true,
        role: true,
        activationStatus: true,
      },
    });

    if (!customer || customer.role !== UserRole.DEMO_USER) {
      throw new NotFoundException('Customer not found');
    }

    const reason = dto.reason.trim();
    if (!reason) {
      throw new BadRequestException('Reason is required');
    }

    const adminIdentifier = await this.getAdminIdentifier(adminUserId);
    const nextStatus =
      dto.status === 'SUSPENDED'
        ? ActivationStatus.SUSPENDED
        : ActivationStatus.ACTIVATED;

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: customerId },
        data: { activationStatus: nextStatus },
        select: {
          id: true,
          fullName: true,
          phoneNumber: true,
          activationStatus: true,
          updatedAt: true,
        },
      });

      if (nextStatus === ActivationStatus.SUSPENDED) {
        const now = new Date();
        await tx.session.updateMany({
          where: { userId: customerId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.ussdSession.updateMany({
          where: { userId: customerId, status: 'ACTIVE' },
          data: { status: 'CANCELLED', lastActivityAt: now },
        });
      }

      await this.auditService.record(
        {
          adminUserId,
          adminIdentifier,
          actionType:
            nextStatus === ActivationStatus.SUSPENDED
              ? 'CUSTOMER_SUSPENDED'
              : 'CUSTOMER_REACTIVATED',
          targetType: 'USER',
          targetId: customerId,
          outcome: 'SUCCESS',
          metadata: {
            previousStatus: customer.activationStatus,
            newStatus: nextStatus,
            reason,
          },
        },
        tx,
      );

      return user;
    });

    return updated;
  }

  async listActivations(query: AdminActivationListQueryDto) {
    await this.activationService.expireStaleAvailableCodes();

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.ActivationWhereInput = {
      ...(query.status
        ? { status: query.status as ActivationStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { installationId: { contains: search, mode: 'insensitive' } },
              {
                user: {
                  is: {
                    OR: [
                      { fullName: { contains: search, mode: 'insensitive' } },
                      { phoneNumber: { contains: search, mode: 'insensitive' } },
                      { email: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total, availableCount, activatedCount, expiredCount, revokedCount] =
      await Promise.all([
        this.prisma.activation.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
          select: {
            id: true,
            status: true,
            expiresAt: true,
            usedAt: true,
            activatedAt: true,
            revokedAt: true,
            revokedReason: true,
            installationId: true,
            createdByAdminId: true,
            createdAt: true,
            userId: true,
            user: {
              select: {
                id: true,
                fullName: true,
                phoneNumber: true,
                email: true,
                activationStatus: true,
              },
            },
          },
        }),
        this.prisma.activation.count({ where }),
        this.prisma.activation.count({
          where: { status: ActivationStatus.AVAILABLE },
        }),
        this.prisma.activation.count({
          where: { status: ActivationStatus.ACTIVATED },
        }),
        this.prisma.activation.count({
          where: { status: ActivationStatus.EXPIRED },
        }),
        this.prisma.activation.count({
          where: { status: ActivationStatus.REVOKED },
        }),
      ]);

    return {
      items,
      pagination: this.buildPagination(page, limit, total),
      summary: {
        available: availableCount,
        activated: activatedCount,
        expired: expiredCount,
        revoked: revokedCount,
      },
    };
  }

  async generateActivation(
    dto: AdminGenerateActivationDto,
    adminUserId: string,
  ) {
    const result = await this.activationService.generateCode(dto, adminUserId);
    const adminIdentifier = await this.getAdminIdentifier(adminUserId);

    await this.auditService.record({
      adminUserId,
      adminIdentifier,
      actionType: 'ACTIVATION_GENERATED',
      targetType: 'ACTIVATION',
      targetId: result.id,
      outcome: 'SUCCESS',
      metadata: {
        boundUserId: result.userId,
        expiresAt: result.expiresAt,
      },
    });

    return result;
  }

  async revokeActivation(
    activationId: string,
    dto: AdminRevokeActivationDto,
    adminUserId: string,
  ) {
    const result = await this.activationService.revoke({
      activationId,
      reason: dto.reason,
      revokeUser: dto.revokeUser,
    });
    const adminIdentifier = await this.getAdminIdentifier(adminUserId);

    await this.auditService.record({
      adminUserId,
      adminIdentifier,
      actionType: 'ACTIVATION_REVOKED',
      targetType: 'ACTIVATION',
      targetId: activationId,
      outcome: 'SUCCESS',
      metadata: {
        revokedCount: result.revokedCount,
        reason: dto.reason ?? 'Revoked by administrator',
        revokeUser: dto.revokeUser !== false,
      },
    });

    return result;
  }

  async listAccessRequests(query: AdminAccessRequestListQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.AccessRequestWhereInput = {
      ...(query.status ? { status: query.status as AccessRequestStatus } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { fullName: { contains: search, mode: 'insensitive' } },
              { phoneNumber: { contains: search, mode: 'insensitive' } },
              { installationId: { contains: search, mode: 'insensitive' } },
              {
                user: {
                  is: {
                    OR: [
                      { email: { contains: search, mode: 'insensitive' } },
                      { phoneNumber: { contains: search, mode: 'insensitive' } },
                      { fullName: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total, pendingCount, approvedCount, rejectedCount] =
      await Promise.all([
        this.prisma.accessRequest.findMany({
          where,
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
          skip,
          take: limit,
          select: {
            id: true,
            email: true,
            fullName: true,
            phoneNumber: true,
            installationId: true,
            status: true,
            userId: true,
            activationId: true,
            reviewedByAdminId: true,
            reviewedAt: true,
            rejectionReason: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                fullName: true,
                phoneNumber: true,
                email: true,
                activationStatus: true,
              },
            },
          },
        }),
        this.prisma.accessRequest.count({ where }),
        this.prisma.accessRequest.count({
          where: { status: AccessRequestStatus.PENDING },
        }),
        this.prisma.accessRequest.count({
          where: { status: AccessRequestStatus.APPROVED },
        }),
        this.prisma.accessRequest.count({
          where: { status: AccessRequestStatus.REJECTED },
        }),
      ]);

    return {
      items,
      pagination: this.buildPagination(page, limit, total),
      summary: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    };
  }

  async approveAccessRequest(
    requestId: string,
    dto: ApproveAccessRequestDto,
    adminUserId: string,
  ) {
    const adminIdentifier = await this.getAdminIdentifier(adminUserId);
    const now = new Date();
    const initialBalanceDecimal = new Prisma.Decimal(
      dto.initialBalance ?? '25000.00',
    );

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const req = await tx.accessRequest.findUnique({
        where: { id: requestId },
      });
      if (!req) {
        throw new NotFoundException('Access request not found');
      }
      if (req.status !== AccessRequestStatus.PENDING) {
        throw new ConflictException('Access request has already been processed');
      }

      const claimed = await tx.accessRequest.updateMany({
        where: { id: requestId, status: AccessRequestStatus.PENDING },
        data: {
          status: AccessRequestStatus.APPROVED,
          reviewedByAdminId: adminUserId,
          reviewedAt: now,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Access request has already been processed');
      }

      const email = req.email.trim().toLowerCase();
      let user = await tx.user.findUnique({
        where: { email },
        include: { accounts: { orderBy: { createdAt: 'asc' }, take: 1 } },
      });

      if (user) {
        if (user.role !== UserRole.DEMO_USER) {
          throw new ConflictException(
            'Email belongs to an administrative or system account',
          );
        }
        if (user.activationStatus === ActivationStatus.SUSPENDED) {
          throw new ConflictException('Customer account is suspended');
        }
        if (user.activationStatus === ActivationStatus.ACTIVATED) {
          throw new ConflictException('User account is already activated');
        }
        if (
          user.activationStatus === ActivationStatus.REVOKED ||
          user.activationStatus === ActivationStatus.EXPIRED
        ) {
          user = await tx.user.update({
            where: { id: user.id },
            data: {
              activationStatus: ActivationStatus.PENDING,
              fullName: req.fullName,
              pinHash: null,
              failedPinAttempts: 0,
              lockedUntil: null,
            },
            include: { accounts: { orderBy: { createdAt: 'asc' }, take: 1 } },
          });
        }
        // Supersede any older unredeemed activation codes bound to this customer
        await tx.activation.updateMany({
          where: {
            userId: user.id,
            status: { in: [ActivationStatus.GENERATED, ActivationStatus.AVAILABLE] },
          },
          data: {
            status: ActivationStatus.REVOKED,
            revokedAt: now,
            revokedReason: 'Superseded by new approved access request',
          },
        });
      } else {
        let assignedPhone = req.phoneNumber?.trim() || null;
        if (assignedPhone) {
          const phoneConflict = await tx.user.findUnique({
            where: { phoneNumber: assignedPhone },
            select: { id: true, email: true },
          });
          if (phoneConflict) {
            throw new ConflictException(
              'Requested mobile number is already assigned to another customer',
            );
          }
        } else {
          assignedPhone = await this.allocateUniquePhoneNumber(tx);
        }

        user = await tx.user.create({
          data: {
            fullName: req.fullName,
            email,
            phoneNumber: assignedPhone,
            role: UserRole.DEMO_USER,
            activationStatus: ActivationStatus.PENDING,
          },
          include: { accounts: { orderBy: { createdAt: 'asc' }, take: 1 } },
        });
      }

      let primaryAccountNumber = user.accounts[0]?.accountNumber ?? null;
      if (!primaryAccountNumber) {
        primaryAccountNumber = await this.allocateUniqueAccountNumber(tx);
        await tx.account.create({
          data: {
            userId: user.id,
            accountNumber: primaryAccountNumber,
            accountType: AccountType.SAVING,
            balance: initialBalanceDecimal,
            currency: 'ETB',
            isActive: true,
          },
        });
      }

      const activation = await this.activationService.createActivationCodeInTx(
        tx,
        {
          userId: user.id,
          adminId: adminUserId,
          ttlHours: dto.ttlHours,
        },
      );

      await tx.accessRequest.update({
        where: { id: requestId },
        data: {
          userId: user.id,
          phoneNumber: user.phoneNumber,
          activationId: activation.id,
        },
      });

      await this.auditService.record(
        {
          adminUserId,
          adminIdentifier,
          actionType: 'ACCESS_REQUEST_APPROVED',
          targetType: 'ACCESS_REQUEST',
          targetId: requestId,
          outcome: 'SUCCESS',
          metadata: {
            email,
            boundUserId: user.id,
            activationId: activation.id,
            accountNumber: primaryAccountNumber,
            expiresAt: activation.expiresAt,
          },
        },
        tx,
      );

      return {
        requestId,
        email,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        accountNumber: primaryAccountNumber,
        activation,
      };
    });
  }

  async rejectAccessRequest(
    requestId: string,
    dto: RejectAccessRequestDto,
    adminUserId: string,
  ) {
    const adminIdentifier = await this.getAdminIdentifier(adminUserId);
    const reason = dto.reason?.trim() || 'Declined by administrator';
    const now = new Date();

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const req = await tx.accessRequest.findUnique({
        where: { id: requestId },
      });
      if (!req) {
        throw new NotFoundException('Access request not found');
      }
      if (req.status !== AccessRequestStatus.PENDING) {
        throw new ConflictException('Access request has already been processed');
      }

      const claimed = await tx.accessRequest.updateMany({
        where: { id: requestId, status: AccessRequestStatus.PENDING },
        data: {
          status: AccessRequestStatus.REJECTED,
          rejectionReason: reason,
          reviewedByAdminId: adminUserId,
          reviewedAt: now,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Access request has already been processed');
      }

      const updated = await tx.accessRequest.findUniqueOrThrow({
        where: { id: requestId },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          rejectionReason: true,
          reviewedAt: true,
        },
      });

      await this.auditService.record(
        {
          adminUserId,
          adminIdentifier,
          actionType: 'ACCESS_REQUEST_REJECTED',
          targetType: 'ACCESS_REQUEST',
          targetId: requestId,
          outcome: 'SUCCESS',
          metadata: {
            email: req.email,
            reason,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async listAccounts(query: AdminAccountListQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.AccountWhereInput = {
      ...(query.isActive !== undefined
        ? { isActive: query.isActive === 'true' }
        : {}),
      ...(search
        ? {
            OR: [
              { accountNumber: { contains: search, mode: 'insensitive' } },
              {
                user: {
                  is: {
                    OR: [
                      { fullName: { contains: search, mode: 'insensitive' } },
                      { phoneNumber: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.account.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          accountNumber: true,
          accountType: true,
          balance: true,
          currency: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              fullName: true,
              phoneNumber: true,
              activationStatus: true,
            },
          },
        },
      }),
      this.prisma.account.count({ where }),
    ]);

    return {
      items: items.map((acc) => ({
        ...acc,
        user: {
          ...acc.user,
          fullName: sanitizePresentationText(acc.user.fullName) ?? acc.user.fullName,
        },
        balance: acc.balance.toFixed(2),
      })),
      pagination: this.buildPagination(page, limit, total),
    };
  }

  async getAccountDetail(accountId: string) {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        id: true,
        accountNumber: true,
        accountType: true,
        balance: true,
        currency: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            fullName: true,
            phoneNumber: true,
            activationStatus: true,
          },
        },
        ledgerEntries: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            entryType: true,
            amount: true,
            currency: true,
            createdAt: true,
            transaction: {
              select: {
                id: true,
                referenceNumber: true,
                transactionType: true,
                reason: true,
                status: true,
              },
            },
          },
        },
        adjustments: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          select: {
            id: true,
            adjustmentType: true,
            actorRole: true,
            actorUserId: true,
            actorIdentifier: true,
            amount: true,
            previousBalance: true,
            resultingBalance: true,
            reason: true,
            idempotencyKey: true,
            createdAt: true,
            adminUser: {
              select: { id: true, fullName: true, email: true },
            },
            actorUser: {
              select: { id: true, fullName: true, email: true, phoneNumber: true },
            },
          },
        },
      },
    });

    if (!account) {
      throw new NotFoundException('Account not found');
    }

    return {
      ...account,
      user: {
        ...account.user,
        fullName:
          sanitizePresentationText(account.user.fullName) ??
          account.user.fullName,
      },
      balance: account.balance.toFixed(2),
      ledgerEntries: account.ledgerEntries.map((le) => ({
        ...le,
        amount: le.amount.toFixed(2),
      })),
      adjustments: account.adjustments.map((adj) => ({
        ...adj,
        reason: sanitizePresentationText(adj.reason) ?? adj.reason,
        amount: adj.amount.toFixed(2),
        previousBalance: adj.previousBalance.toFixed(2),
        resultingBalance: adj.resultingBalance.toFixed(2),
      })),
    };
  }

  async adjustAccountBalance(
    accountId: string,
    dto: AccountAdjustmentDto,
    adminUserId: string,
  ) {
    const targetAccount = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { accountType: true },
    });
    if (targetAccount?.accountType === AccountType.EXTERNAL_CLEARING) {
      throw new BadRequestException(
        'Settlement account cannot be manually adjusted.',
      );
    }

    return this.accountsService.executeAuthoritativeBalanceAdjustment({
      accountId,
      adjustmentType: dto.adjustmentType,
      amount: dto.amount,
      reason: dto.reason,
      idempotencyKey: dto.idempotencyKey,
      actorRole: 'ADMIN',
      actorUserId: adminUserId,
    });
  }

  async listTransactions(query: AdminTransactionListQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (query.from) {
      createdAtFilter.gte = new Date(query.from);
    }
    if (query.to) {
      const endDate = new Date(query.to);
      if (query.to.length <= 10) {
        endDate.setUTCHours(23, 59, 59, 999);
      }
      createdAtFilter.lte = endDate;
    }

    const where: Prisma.TransactionWhereInput = {
      ...(query.status ? { status: query.status as TransactionStatus } : {}),
      ...(query.from || query.to ? { createdAt: createdAtFilter } : {}),
      ...(search
        ? {
            OR: [
              { referenceNumber: { contains: search, mode: 'insensitive' } },
              { senderName: { contains: search, mode: 'insensitive' } },
              { recipientName: { contains: search, mode: 'insensitive' } },
              { reason: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              {
                recipientAccountNumber: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
              {
                sourceAccount: {
                  accountNumber: { contains: search, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          referenceNumber: true,
          transactionType: true,
          destinationType: true,
          status: true,
          amount: true,
          serviceCharge: true,
          vat: true,
          totalDebit: true,
          currency: true,
          reason: true,
          description: true,
          senderName: true,
          recipientName: true,
          recipientAccountNumber: true,
          createdAt: true,
          completedAt: true,
          sourceAccount: { select: { id: true, accountNumber: true } },
          senderUser: { select: { id: true, phoneNumber: true } },
          receipt: { select: { receiptReference: true } },
          adjustment: {
            select: {
              adjustmentType: true,
              actorRole: true,
              actorIdentifier: true,
            },
          },
          ledgerEntries: {
            select: { entryType: true },
            take: 1,
          },
        },
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return {
      items: items.map((tx) => ({
        ...tx,
        amount: tx.amount.toFixed(2),
        serviceCharge: tx.serviceCharge.toFixed(2),
        vat: tx.vat.toFixed(2),
        totalDebit: tx.totalDebit.toFixed(2),
        receiptReference: tx.receipt?.receiptReference ?? null,
        senderName: resolveHistoricalSenderName(tx.senderName),
        adjustmentType:
          tx.adjustment?.adjustmentType ??
          (tx.transactionType === TransactionType.ADMIN_ADJUSTMENT ||
          tx.transactionType === TransactionType.CUSTOMER_ADJUSTMENT
            ? tx.ledgerEntries[0]?.entryType ?? null
            : null),
        adjustmentActorRole: tx.adjustment?.actorRole ?? null,
        adjustmentActorIdentifier: tx.adjustment?.actorIdentifier ?? null,
      })),
      pagination: this.buildPagination(page, limit, total),
    };
  }

  async getTransactionDetail(transactionId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        id: true,
        referenceNumber: true,
        transactionType: true,
        destinationType: true,
        status: true,
        amount: true,
        serviceCharge: true,
        vat: true,
        totalDebit: true,
        currency: true,
        reason: true,
        description: true,
        senderName: true,
        recipientName: true,
        recipientAccountNumber: true,
        createdAt: true,
        completedAt: true,
        sourceAccount: {
          select: { id: true, accountNumber: true, accountType: true },
        },
        recipientAccount: {
          select: { id: true, accountNumber: true, accountType: true },
        },
        senderUser: { select: { id: true, phoneNumber: true } },
        recipientUser: {
          select: { id: true, fullName: true, phoneNumber: true },
        },
        adjustment: {
          select: {
            adjustmentType: true,
            actorRole: true,
            actorIdentifier: true,
            previousBalance: true,
            resultingBalance: true,
          },
        },
        receipt: {
          select: {
            id: true,
            receiptReference: true,
            receiptData: true,
            createdAt: true,
          },
        },
        ledgerEntries: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            entryType: true,
            amount: true,
            currency: true,
            createdAt: true,
            account: { select: { id: true, accountNumber: true } },
          },
        },
      },
    });

    if (!tx) {
      throw new NotFoundException('Transaction not found');
    }

    const normalizedReceipt = tx.receipt
      ? {
          ...tx.receipt,
          receiptData: normalizeReceiptHistoricalSender(
            tx.receipt.receiptData,
            tx.senderName,
          ),
        }
      : null;

    return {
      ...tx,
      description: sanitizePresentationText(tx.description),
      senderName: resolveHistoricalSenderName(tx.senderName),
      receipt: normalizedReceipt,
      amount: tx.amount.toFixed(2),
      serviceCharge: tx.serviceCharge.toFixed(2),
      vat: tx.vat.toFixed(2),
      totalDebit: tx.totalDebit.toFixed(2),
      adjustment: tx.adjustment
        ? {
            ...tx.adjustment,
            previousBalance: tx.adjustment.previousBalance.toFixed(2),
            resultingBalance: tx.adjustment.resultingBalance.toFixed(2),
          }
        : null,
      ledgerEntries: tx.ledgerEntries.map((le) => ({
        ...le,
        amount: le.amount.toFixed(2),
      })),
    };
  }

  async listMessages(query: AdminMessageListQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.MessageWhereInput = {
      ...(query.isRead !== undefined ? { isRead: query.isRead === 'true' } : {}),
      ...(search
        ? {
            OR: [
              { messageBody: { contains: search, mode: 'insensitive' } },
              { sender: { contains: search, mode: 'insensitive' } },
              {
                user: {
                  is: {
                    OR: [
                      { fullName: { contains: search, mode: 'insensitive' } },
                      { phoneNumber: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
              {
                transaction: {
                  is: {
                    referenceNumber: { contains: search, mode: 'insensitive' },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.message.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          sender: true,
          messageBody: true,
          messageType: true,
          isRead: true,
          createdAt: true,
          user: {
            select: { id: true, fullName: true, phoneNumber: true },
          },
          transaction: {
            select: { id: true, referenceNumber: true },
          },
        },
      }),
      this.prisma.message.count({ where }),
    ]);

    return {
      items: items.map((m) => ({
        ...m,
        sender: normalizeNotificationSender(m.sender),
        messageBody: normalizeNotificationBody(m.messageBody),
        referenceNumber: m.transaction?.referenceNumber ?? null,
      })),
      pagination: this.buildPagination(page, limit, total),
    };
  }
}

