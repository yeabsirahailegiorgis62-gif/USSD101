import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AccountType,
  ActivationStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  ActivateDto,
  GenerateActivationDto,
  RevokeActivationDto,
  SyncCredentialDto,
  VerifyActivationDto,
} from './dto/activation.dto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface ActivationCredentialPayload {
  typ?: string;
  aid?: string;
  iid?: string | null;
  sub?: string;
}

@Injectable()
export class ActivationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
  ) {}

  private normalizeCode(code: string): string {
    return code.replace(/[\s-]+/g, '').trim().toUpperCase();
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
    return chars;
  }

  private getSaltRounds(): number {
    return this.configService.get<number>('app.bcryptSaltRounds') ?? 10;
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

  private async allocateUniqueSyntheticPhone(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const suffix = String(randomInt(10_000_000, 99_999_999));
      const candidate = `09${suffix}`;
      const exists = await tx.user.findUnique({
        where: { phoneNumber: candidate },
        select: { id: true },
      });
      if (!exists) {
        return candidate;
      }
    }
    throw new ConflictException('Unable to allocate unique demo user identifier');
  }

  async createActivationCodeInTx(
    tx: Prisma.TransactionClient,
    params: {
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

    let rawCode = '';
    let activationCodeHash = '';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      rawCode = this.generateRawCode();
      activationCodeHash = this.hashCode(rawCode);
      const exists = await tx.activation.findUnique({
        where: { activationCodeHash },
        select: { id: true },
      });
      if (!exists) {
        break;
      }
    }

    // Lifecycle: GENERATED -> AVAILABLE
    const created = await tx.activation.create({
      data: {
        activationCodeHash,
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
      if (dto.userId) {
        const existingUser = await tx.user.findUnique({
          where: { id: dto.userId },
          select: {
            id: true,
            role: true,
          },
        });
        if (!existingUser) {
          throw new NotFoundException('Target user not found');
        }
        if (existingUser.role !== UserRole.DEMO_USER) {
          throw new ConflictException(
            'Activation codes cannot be bound to administrative or system accounts',
          );
        }
      }

      return this.createActivationCodeInTx(tx, {
        userId: dto.userId ?? null,
        adminId,
        ttlHours: dto.ttlHours,
      });
    });
  }

  async verifyCode(dto: VerifyActivationDto) {
    const hash = this.hashCode(dto.activationCode);

    const record = await this.prisma.activation.findUnique({
      where: { activationCodeHash: hash },
    });

    if (!record) {
      throw new NotFoundException('Invalid activation code');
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
      status: record.status,
      expiresAt: record.expiresAt,
    };
  }

  async activate(dto: ActivateDto) {
    const hash = this.hashCode(dto.activationCode);
    const now = new Date();

    const lookup = await this.prisma.activation.findUnique({
      where: { activationCodeHash: hash },
      select: { id: true },
    });

    if (!lookup) {
      throw new NotFoundException('Invalid activation code');
    }

    const txResult = await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        // Serialize concurrent attempts targeting the exact same activation code
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`activation_record:${lookup.id}`}))`;

        const record = await tx.activation.findUnique({
          where: { id: lookup.id },
        });

        if (!record) {
          throw new NotFoundException('Invalid activation code');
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
          return { expiredId: record.id } as const;
        }

        if (record.status !== ActivationStatus.AVAILABLE) {
          throw new BadRequestException('Activation code is not available');
        }

        let user = dto.userId
          ? await tx.user.findUnique({
              where: { id: dto.userId },
              include: { accounts: { orderBy: { createdAt: 'asc' } } },
            })
          : record.userId
            ? await tx.user.findUnique({
                where: { id: record.userId },
                include: { accounts: { orderBy: { createdAt: 'asc' } } },
              })
            : null;

        if (dto.userId && !user) {
          throw new NotFoundException('Target user not found');
        }

        if (user) {
          if (user.role !== UserRole.DEMO_USER) {
            throw new ConflictException(
              'Activation cannot be applied to an administrative or system account',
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
          const syntheticPhone = await this.allocateUniqueSyntheticPhone(tx);
          const defaultPinHash = await bcrypt.hash('1234', this.getSaltRounds());
          user = await tx.user.create({
            data: {
              fullName: 'Mobile Banking User',
              phoneNumber: syntheticPhone,
              pinHash: defaultPinHash,
              role: UserRole.DEMO_USER,
              activationStatus: ActivationStatus.ACTIVATED,
            },
            include: { accounts: { orderBy: { createdAt: 'asc' } } },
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
            installationId: dto.installationId ?? null,
          },
        });

        if (claimed.count !== 1) {
          throw new ConflictException('Activation code has already been used');
        }

        const hasPin = Boolean(user.pinHash);
        const pinSetupToken = hasPin
          ? undefined
          : randomBytes(32).toString('hex');
        const pinSetupTokenHash = pinSetupToken
          ? createHash('sha256').update(pinSetupToken).digest('hex')
          : null;
        const pinSetupExpiresAt = pinSetupToken
          ? new Date(now.getTime() + 15 * 60 * 1000)
          : null;

        // Transition USED -> ACTIVATED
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
          const createdAccount = await tx.account.create({
            data: {
              userId: user.id,
              accountNumber,
              accountType: AccountType.SAVING,
              balance: new Prisma.Decimal('25000.00'),
              currency: 'ETB',
              isActive: true,
            },
          });
          user.accounts = [createdAccount];
        }

        let accessToken: string | undefined;
        let sessionExpiresAt: Date | undefined;
        if (hasPin) {
          const sessionId = randomUUID();
          accessToken = await this.jwtService.signAsync(
            {
              sub: user.id,
              sid: sessionId,
              phoneNumber: user.phoneNumber,
              role: user.role,
            },
            { expiresIn: '30d' },
          );
          const decoded = this.jwtService.decode(accessToken) as {
            exp?: number;
          } | null;
          sessionExpiresAt = decoded?.exp
            ? new Date(decoded.exp * 1000)
            : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

          await tx.session.create({
            data: {
              id: sessionId,
              userId: user.id,
              tokenHash: createHash('sha256').update(accessToken).digest('hex'),
              expiresAt: sessionExpiresAt,
            },
          });
        }

        const activationCredential = await this.jwtService.signAsync(
          {
            typ: 'ACTIVATION_CREDENTIAL',
            aid: activated.id,
            iid: dto.installationId ?? null,
            sub: user.id,
          },
          { expiresIn: '3650d' },
        );

        return {
          expiredId: null,
          payload: {
            ...activated,
            activationCredential,
            ...(accessToken ? { accessToken, sessionExpiresAt } : {}),
            ...(pinSetupToken ? { pinSetupToken } : {}),
            hasPin,
            phoneNumber: user.phoneNumber,
            fullName: user.fullName,
            user: {
              id: user.id,
              fullName: user.fullName,
              phoneNumber: user.phoneNumber,
              role: user.role,
              activationStatus: ActivationStatus.ACTIVATED,
              accounts: user.accounts.map((acc) => ({
                id: acc.id,
                accountNumber: acc.accountNumber,
                accountType: acc.accountType,
                balance: acc.balance.toFixed(2),
                currency: acc.currency,
                isActive: acc.isActive,
              })),
            },
          },
        } as const;
      },
    );

    if (txResult.expiredId) {
      await this.prisma.activation.updateMany({
        where: {
          id: txResult.expiredId,
          status: { in: [ActivationStatus.GENERATED, ActivationStatus.AVAILABLE] },
        },
        data: { status: ActivationStatus.EXPIRED },
      });
      throw new GoneException('Activation code has expired');
    }

    return txResult.payload;
  }

  async syncCredentialStatus(dto: SyncCredentialDto) {
    let decoded: ActivationCredentialPayload;
    try {
      decoded = await this.jwtService.verifyAsync<ActivationCredentialPayload>(
        dto.activationCredential,
      );
    } catch {
      return {
        active: false,
        status: 'INVALID',
        reason: 'Activation credential signature is invalid',
      };
    }

    if (
      decoded.typ !== 'ACTIVATION_CREDENTIAL' ||
      !decoded.aid ||
      !decoded.sub
    ) {
      return {
        active: false,
        status: 'INVALID',
        reason: 'Malformed activation credential',
      };
    }

    if (
      decoded.iid &&
      dto.installationId &&
      decoded.iid !== dto.installationId
    ) {
      return {
        active: false,
        status: ActivationStatus.REVOKED,
        reason: 'Activation credential does not belong to this installation',
      };
    }

    const activation = await this.prisma.activation.findUnique({
      where: { id: decoded.aid },
      include: {
        user: {
          include: {
            accounts: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });

    if (!activation || !activation.user || activation.user.id !== decoded.sub) {
      return {
        active: false,
        status: ActivationStatus.REVOKED,
        reason: 'Activation record is no longer valid',
      };
    }

    if (
      activation.status === ActivationStatus.REVOKED ||
      activation.user.activationStatus === ActivationStatus.REVOKED
    ) {
      return {
        active: false,
        status: ActivationStatus.REVOKED,
        reason:
          activation.revokedReason ?? 'Activation has been revoked by administrator',
      };
    }

    if (
      activation.status !== ActivationStatus.ACTIVATED ||
      activation.user.activationStatus !== ActivationStatus.ACTIVATED
    ) {
      return {
        active: false,
        status: activation.user.activationStatus ?? activation.status,
        reason: 'Activation is not active',
      };
    }

    return {
      active: true,
      status: ActivationStatus.ACTIVATED,
      activationId: activation.id,
      user: {
        id: activation.user.id,
        fullName: activation.user.fullName,
        phoneNumber: activation.user.phoneNumber,
        role: activation.user.role,
        activationStatus: activation.user.activationStatus,
        accounts: activation.user.accounts.map((acc) => ({
          id: acc.id,
          accountNumber: acc.accountNumber,
          accountType: acc.accountType,
          balance: acc.balance.toFixed(2),
          currency: acc.currency,
          isActive: acc.isActive,
        })),
      },
    };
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
        activationStatus:
          latest?.user?.activationStatus ?? latest?.status ?? 'UNACTIVATED',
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
