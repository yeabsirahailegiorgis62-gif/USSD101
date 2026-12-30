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
  AccountType,
  ActivationStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import {
  ETHIOPIAN_MOBILE_REGEX,
  normalizeEthiopianPhone,
} from '../../common/utils/phone';
import { PrismaService } from '../../database/prisma.service';
import {
  ActivateDto,
  GenerateActivationDto,
  RevokeActivationDto,
  VerifyActivationDto,
} from './dto/activation.dto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class ActivationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  private normalizeCode(code: string): string {
    return code.trim().toUpperCase();
  }

  private hashCode(code: string): string {
    const pepper =
      this.configService.get<string>('app.jwtSecret') ?? 'demo-activation-pepper';
    return createHmac('sha256', pepper)
      .update(this.normalizeCode(code))
      .digest('hex');
  }

  private generateRawCode(): string {
    const bytes = randomBytes(8);
    let chars = '';
    for (let i = 0; i < 8; i += 1) {
      const idx = (bytes[i] ?? 0) % CODE_ALPHABET.length;
      chars += CODE_ALPHABET[idx];
    }
    return `CBE-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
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

  async createActivationCodeInTx(
    tx: Prisma.TransactionClient,
    params: {
      phoneNumber: string;
      intendedFullName?: string | null;
      userId?: string | null;
      adminId: string;
      ttlHours?: number;
    },
  ) {
    const ttlHours =
      params.ttlHours ??
      this.configService.get<number>('app.activationCodeTtlHours') ??
      24;
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    const rawCode = this.generateRawCode();
    const activationCodeHash = this.hashCode(rawCode);

    // Lifecycle: GENERATED -> AVAILABLE
    const created = await tx.activation.create({
      data: {
        activationCodeHash,
        phoneNumber: params.phoneNumber,
        intendedFullName: params.intendedFullName?.trim() || null,
        status: ActivationStatus.GENERATED,
        expiresAt,
        userId: params.userId ?? null,
        createdByAdminId: params.adminId,
      },
    });

    const available = await tx.activation.update({
      where: { id: created.id },
      data: { status: ActivationStatus.AVAILABLE },
      select: {
        id: true,
        phoneNumber: true,
        intendedFullName: true,
        status: true,
        expiresAt: true,
        userId: true,
        createdAt: true,
      },
    });

    return {
      ...available,
      activationCode: rawCode,
    };
  }

  async generateCode(dto: GenerateActivationDto, adminId: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      let existingUser = dto.userId
        ? await tx.user.findUnique({
            where: { id: dto.userId },
            select: {
              id: true,
              fullName: true,
              phoneNumber: true,
              role: true,
              activationStatus: true,
            },
          })
        : null;

      if (dto.userId && !existingUser) {
        throw new NotFoundException('Target user not found');
      }

      const rawPhone = dto.phoneNumber ?? existingUser?.phoneNumber ?? '';
      const normalizedPhone = normalizeEthiopianPhone(rawPhone);
      if (!ETHIOPIAN_MOBILE_REGEX.test(normalizedPhone)) {
        throw new BadRequestException(
          'A valid 10-digit Ethiopian phone number (09XXXXXXXX or 07XXXXXXXX) is required',
        );
      }

      if (existingUser && existingUser.phoneNumber !== normalizedPhone) {
        throw new ConflictException('Target user phone number does not match');
      }

      // Serialize code generation per phone number to prevent duplicate/conflicting records
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`activation_phone:${normalizedPhone}`}))`;

      if (!existingUser) {
        existingUser = await tx.user.findUnique({
          where: { phoneNumber: normalizedPhone },
          select: {
            id: true,
            fullName: true,
            phoneNumber: true,
            role: true,
            activationStatus: true,
          },
        });
      }

      if (existingUser) {
        if (existingUser.role !== UserRole.DEMO_USER) {
          throw new ConflictException(
            'This phone number belongs to an administrative or system account',
          );
        }
        if (existingUser.activationStatus === ActivationStatus.ACTIVATED) {
          throw new ConflictException(
            'This phone number is already activated. Deactivate the account before generating a new code.',
          );
        }
      }

      const now = new Date();
      // Expire any stale unused codes for this phone number before checking conflicts
      await tx.activation.updateMany({
        where: {
          phoneNumber: normalizedPhone,
          status: { in: [ActivationStatus.GENERATED, ActivationStatus.AVAILABLE] },
          expiresAt: { lte: now },
        },
        data: { status: ActivationStatus.EXPIRED },
      });

      const activeUnused = await tx.activation.findFirst({
        where: {
          phoneNumber: normalizedPhone,
          status: { in: [ActivationStatus.GENERATED, ActivationStatus.AVAILABLE] },
          expiresAt: { gt: now },
        },
        select: { id: true },
      });

      if (activeUnused) {
        throw new ConflictException(
          'An unused activation code already exists for this phone number. Revoke it first before generating a new code.',
        );
      }

      const intendedFullName =
        dto.fullName?.trim() || existingUser?.fullName || null;

      return this.createActivationCodeInTx(tx, {
        phoneNumber: normalizedPhone,
        intendedFullName,
        userId: existingUser?.id ?? null,
        adminId,
        ttlHours: dto.ttlHours,
      });
    });
  }

  async verifyCode(dto: VerifyActivationDto) {
    const hash = this.hashCode(dto.activationCode);
    const normalizedPhone = dto.phoneNumber
      ? normalizeEthiopianPhone(dto.phoneNumber)
      : undefined;

    const record = await this.prisma.activation.findUnique({
      where: { activationCodeHash: hash },
    });

    if (!record) {
      if (normalizedPhone) {
        const phoneHasRecord = await this.prisma.activation.findFirst({
          where: { phoneNumber: normalizedPhone },
          select: { id: true },
        });
        if (!phoneHasRecord) {
          throw new NotFoundException(
            'No activation record found for this phone number',
          );
        }
      }
      throw new NotFoundException('Invalid activation code');
    }

    if (
      normalizedPhone &&
      record.phoneNumber &&
      record.phoneNumber !== normalizedPhone
    ) {
      throw new BadRequestException(
        'Activation code does not match this phone number',
      );
    }

    if (record.status === ActivationStatus.REVOKED) {
      throw new GoneException('Activation code has been revoked');
    }

    if (
      record.status === ActivationStatus.USED ||
      record.status === ActivationStatus.ACTIVATED
    ) {
      throw new ConflictException('Activation code has already been used');
    }

    if (
      record.status === ActivationStatus.EXPIRED ||
      record.expiresAt.getTime() <= Date.now()
    ) {
      if (record.status !== ActivationStatus.EXPIRED) {
        await this.prisma.activation.update({
          where: { id: record.id },
          data: { status: ActivationStatus.EXPIRED },
        });
      }
      throw new GoneException('Activation code has expired');
    }

    if (record.status !== ActivationStatus.AVAILABLE) {
      throw new BadRequestException('Activation code is not available');
    }

    return {
      valid: true,
      activationId: record.id,
      phoneNumber: record.phoneNumber,
      status: record.status,
      expiresAt: record.expiresAt,
    };
  }

  async activate(dto: ActivateDto) {
    const hash = this.hashCode(dto.activationCode);
    const now = new Date();

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      let resolvedPhone = dto.phoneNumber
        ? normalizeEthiopianPhone(dto.phoneNumber)
        : undefined;

      if (!resolvedPhone && dto.userId) {
        const targetUser = await tx.user.findUnique({
          where: { id: dto.userId },
          select: { phoneNumber: true },
        });
        if (!targetUser) {
          throw new NotFoundException('Target user not found');
        }
        resolvedPhone = targetUser.phoneNumber;
      }

      if (!resolvedPhone || !ETHIOPIAN_MOBILE_REGEX.test(resolvedPhone)) {
        throw new BadRequestException(
          'Enter a valid 10-digit phone number (09XXXXXXXX or 07XXXXXXXX)',
        );
      }

      // Serialize concurrent activation attempts targeting the same phone number
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`activation_phone:${resolvedPhone}`}))`;

      const record = await tx.activation.findUnique({
        where: { activationCodeHash: hash },
      });

      if (!record) {
        const phoneHasRecord = await tx.activation.findFirst({
          where: { phoneNumber: resolvedPhone },
          select: { id: true },
        });
        if (!phoneHasRecord) {
          throw new NotFoundException(
            'No activation record found for this phone number',
          );
        }
        throw new BadRequestException(
          'Invalid activation code for this phone number',
        );
      }

      if (record.phoneNumber && record.phoneNumber !== resolvedPhone) {
        throw new BadRequestException(
          'Activation code does not match this phone number',
        );
      }

      if (record.status === ActivationStatus.REVOKED) {
        throw new GoneException('Activation code has been revoked');
      }

      if (
        record.status === ActivationStatus.USED ||
        record.status === ActivationStatus.ACTIVATED
      ) {
        throw new ConflictException('Activation code has already been used');
      }

      if (
        record.status === ActivationStatus.EXPIRED ||
        record.expiresAt.getTime() <= now.getTime()
      ) {
        await tx.activation.update({
          where: { id: record.id },
          data: { status: ActivationStatus.EXPIRED },
        });
        throw new GoneException('Activation code has expired');
      }

      if (record.status !== ActivationStatus.AVAILABLE) {
        throw new BadRequestException('Activation code is not available');
      }

      let user = await tx.user.findUnique({
        where: { phoneNumber: resolvedPhone },
        include: { accounts: { orderBy: { createdAt: 'asc' }, take: 1 } },
      });

      if (user) {
        if (user.role !== UserRole.DEMO_USER) {
          throw new ConflictException(
            'This phone number belongs to an administrative or system account',
          );
        }
        if (user.activationStatus === ActivationStatus.SUSPENDED) {
          throw new ForbiddenException(
            'Account is suspended. Contact an administrator.',
          );
        }
        if (record.userId && record.userId !== user.id) {
          throw new ConflictException(
            'Activation code is bound to another user',
          );
        }
      } else {
        user = await tx.user.create({
          data: {
            fullName: record.intendedFullName?.trim() || 'Mobile Banking User',
            phoneNumber: resolvedPhone,
            role: UserRole.DEMO_USER,
            activationStatus: ActivationStatus.PENDING,
          },
          include: { accounts: { orderBy: { createdAt: 'asc' }, take: 1 } },
        });
      }

      // Single-use atomic claim: AVAILABLE -> USED
      const claimed = await tx.activation.updateMany({
        where: {
          id: record.id,
          status: ActivationStatus.AVAILABLE,
        },
        data: {
          status: ActivationStatus.USED,
          usedAt: now,
          userId: user.id,
          phoneNumber: resolvedPhone,
          installationId: dto.installationId ?? null,
        },
      });

      if (claimed.count !== 1) {
        throw new ConflictException('Activation code has already been used');
      }

      const hasPin = Boolean(user.pinHash);
      const pinSetupToken = hasPin ? undefined : randomBytes(32).toString('hex');
      const pinSetupTokenHash = pinSetupToken
        ? createHash('sha256').update(pinSetupToken).digest('hex')
        : null;
      const pinSetupExpiresAt = pinSetupToken
        ? new Date(now.getTime() + 15 * 60 * 1000)
        : null;

      // Transition USED -> ACTIVATED and mark account activated
      const activated = await tx.activation.update({
        where: { id: record.id },
        data: {
          status: ActivationStatus.ACTIVATED,
          activatedAt: now,
          pinSetupTokenHash,
          pinSetupExpiresAt,
        },
        select: {
          id: true,
          status: true,
          usedAt: true,
          activatedAt: true,
          expiresAt: true,
          installationId: true,
          userId: true,
          phoneNumber: true,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          activationStatus: ActivationStatus.ACTIVATED,
          failedPinAttempts: 0,
          lockedUntil: null,
        },
      });

      if (user.accounts.length === 0) {
        const accountNumber = await this.allocateUniqueAccountNumber(tx);
        await tx.account.create({
          data: {
            userId: user.id,
            accountNumber,
            accountType: AccountType.SAVING,
            balance: new Prisma.Decimal('25000.00'),
            currency: 'ETB',
            isActive: true,
          },
        });
      }

      return {
        ...activated,
        ...(pinSetupToken ? { pinSetupToken } : {}),
        hasPin,
        phoneNumber: user.phoneNumber,
        fullName: user.fullName,
      };
    });
  }

  async getInstallationStatus(installationId?: string) {
    if (!installationId || installationId.trim().length === 0) {
      return {
        isActivated: false,
        activationStatus: 'UNACTIVATED',
        hasPin: false,
        phoneNumber: null,
      };
    }

    const latest = await this.prisma.activation.findFirst({
      where: { installationId: installationId.trim() },
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            phoneNumber: true,
            pinHash: true,
            activationStatus: true,
          },
        },
      },
    });

    if (
      !latest ||
      latest.status !== ActivationStatus.ACTIVATED ||
      !latest.user ||
      latest.user.activationStatus !== ActivationStatus.ACTIVATED
    ) {
      return {
        isActivated: false,
        activationStatus: latest?.user?.activationStatus ?? latest?.status ?? 'UNACTIVATED',
        hasPin: false,
        phoneNumber: null,
      };
    }

    return {
      isActivated: true,
      activationStatus: latest.user.activationStatus,
      hasPin: Boolean(latest.user.pinHash),
      phoneNumber: latest.user.phoneNumber,
    };
  }

  async getStatusForUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        phoneNumber: true,
        activationStatus: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const history = await this.prisma.activation.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        phoneNumber: true,
        status: true,
        expiresAt: true,
        usedAt: true,
        activatedAt: true,
        revokedAt: true,
        revokedReason: true,
        installationId: true,
        createdAt: true,
      },
    });

    return {
      user,
      history,
    };
  }

  async expireStaleAvailableCodes(): Promise<void> {
    await this.prisma.activation.updateMany({
      where: {
        status: { in: [ActivationStatus.GENERATED, ActivationStatus.AVAILABLE] },
        expiresAt: { lte: new Date() },
      },
      data: { status: ActivationStatus.EXPIRED },
    });
  }

  async getAdminOverview(userId?: string) {
    await this.expireStaleAvailableCodes();
    const where = userId ? { userId } : {};
    return this.prisma.activation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        phoneNumber: true,
        intendedFullName: true,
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
            activationStatus: true,
          },
        },
      },
    });
  }

  async revoke(dto: RevokeActivationDto) {
    if (!dto.activationId && !dto.userId) {
      throw new BadRequestException('Either activationId or userId is required');
    }

    const now = new Date();

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      let revokedCount = 0;

      if (dto.activationId) {
        const existing = await tx.activation.findUnique({
          where: { id: dto.activationId },
        });
        if (!existing) {
          throw new NotFoundException('Activation record not found');
        }
        if (existing.status === ActivationStatus.REVOKED) {
          throw new BadRequestException('Activation code is already revoked');
        }
        await tx.activation.update({
          where: { id: dto.activationId },
          data: {
            status: ActivationStatus.REVOKED,
            revokedAt: now,
            revokedReason: dto.reason ?? 'Revoked by activation administrator',
          },
        });
        revokedCount += 1;

        if (dto.revokeUser !== false && existing.userId) {
          await tx.user.update({
            where: { id: existing.userId },
            data: { activationStatus: ActivationStatus.REVOKED },
          });
          await tx.session.updateMany({
            where: { userId: existing.userId, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.ussdSession.updateMany({
            where: { userId: existing.userId, status: 'ACTIVE' },
            data: { status: 'CANCELLED', lastActivityAt: now },
          });
        }
      } else if (dto.userId) {
        const user = await tx.user.findUnique({ where: { id: dto.userId } });
        if (!user) {
          throw new NotFoundException('User not found');
        }

        const res = await tx.activation.updateMany({
          where: {
            userId: dto.userId,
            status: { not: ActivationStatus.REVOKED },
          },
          data: {
            status: ActivationStatus.REVOKED,
            revokedAt: now,
            revokedReason: dto.reason ?? 'Revoked by activation administrator',
          },
        });
        revokedCount = res.count;

        if (dto.revokeUser !== false) {
          await tx.user.update({
            where: { id: dto.userId },
            data: { activationStatus: ActivationStatus.REVOKED },
          });
          await tx.session.updateMany({
            where: { userId: dto.userId, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.ussdSession.updateMany({
            where: { userId: dto.userId, status: 'ACTIVE' },
            data: { status: 'CANCELLED', lastActivityAt: now },
          });
        }
      }

      return {
        revokedCount,
        revokedAt: now,
      };
    });
  }
}
