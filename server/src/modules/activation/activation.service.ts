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
  AccessRequestStatus,
  ActivationStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  ActivateDto,
  GenerateActivationDto,
  RequestAccessDto,
  RevokeActivationDto,
  VerifyActivationDto,
} from './dto/activation.dto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function deriveNameFromEmail(email: string): string {
  const localPart = email.split('@')[0] ?? '';
  const cleaned = localPart
    .split(/[._+-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
    .trim();
  return cleaned.slice(0, 80) || 'Mobile Banking User';
}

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

    const rawCode = this.generateRawCode();
    const activationCodeHash = this.hashCode(rawCode);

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
    if (dto.userId) {
      const user = await this.prisma.user.findUnique({ where: { id: dto.userId } });
      if (!user) {
        throw new NotFoundException('Target user not found');
      }
    }

    return this.prisma.$transaction((tx: Prisma.TransactionClient) =>
      this.createActivationCodeInTx(tx, {
        userId: dto.userId ?? null,
        adminId,
        ttlHours: dto.ttlHours,
      }),
    );
  }

  async requestAccess(dto: RequestAccessDto) {
    const email = dto.email.trim().toLowerCase();
    const cleanPhone = dto.phoneNumber?.trim() || null;
    const cleanInstallationId = dto.installationId?.trim() || null;
    const cleanFullName = dto.fullName?.trim() || deriveNameFromEmail(email);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Serialize concurrent access requests for the same email to prevent duplicate PENDING rows
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`access_req:${email}`}))`;

      const existingUser = await tx.user.findUnique({
        where: { email },
        select: {
          id: true,
          role: true,
          activationStatus: true,
          phoneNumber: true,
        },
      });

      if (existingUser) {
        if (existingUser.role !== UserRole.DEMO_USER) {
          throw new ConflictException(
            'This email cannot be used for customer access requests.',
          );
        }
        if (existingUser.activationStatus === ActivationStatus.SUSPENDED) {
          throw new ForbiddenException(
            'Account is suspended. Please contact an administrator.',
          );
        }
        if (existingUser.activationStatus === ActivationStatus.ACTIVATED) {
          throw new ConflictException(
            'This email is already activated. Sign in with your PIN.',
          );
        }
      }

      if (cleanPhone) {
        const phoneOwner = await tx.user.findUnique({
          where: { phoneNumber: cleanPhone },
          select: { id: true, email: true },
        });
        if (
          phoneOwner &&
          (!existingUser || phoneOwner.id !== existingUser.id) &&
          phoneOwner.email?.toLowerCase() !== email
        ) {
          throw new ConflictException(
            'This mobile number is already registered to another user.',
          );
        }
      }

      const existingPending = await tx.accessRequest.findFirst({
        where: {
          email,
          status: AccessRequestStatus.PENDING,
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingPending) {
        const updated = await tx.accessRequest.update({
          where: { id: existingPending.id },
          data: {
            fullName: dto.fullName?.trim() ? cleanFullName : existingPending.fullName,
            phoneNumber: cleanPhone ?? existingPending.phoneNumber,
            installationId: cleanInstallationId ?? existingPending.installationId,
            userId: existingUser?.id ?? existingPending.userId,
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            phoneNumber: true,
            status: true,
            createdAt: true,
          },
        });

        return {
          ...updated,
          alreadyRequested: true,
        };
      }

      const latestApproved = await tx.accessRequest.findFirst({
        where: {
          email,
          status: AccessRequestStatus.APPROVED,
        },
        orderBy: [{ reviewedAt: 'desc' }, { createdAt: 'desc' }],
      });

      if (latestApproved?.activationId) {
        const activeIssuedCode = await tx.activation.findUnique({
          where: { id: latestApproved.activationId },
          select: { status: true, expiresAt: true },
        });
        if (
          activeIssuedCode &&
          activeIssuedCode.status === ActivationStatus.AVAILABLE &&
          activeIssuedCode.expiresAt.getTime() > Date.now()
        ) {
          const syncedApproved =
            cleanInstallationId && !latestApproved.installationId
              ? await tx.accessRequest.update({
                  where: { id: latestApproved.id },
                  data: { installationId: cleanInstallationId },
                  select: {
                    id: true,
                    email: true,
                    fullName: true,
                    phoneNumber: true,
                    status: true,
                    createdAt: true,
                  },
                })
              : {
                  id: latestApproved.id,
                  email: latestApproved.email,
                  fullName: latestApproved.fullName,
                  phoneNumber:
                    existingUser?.phoneNumber ?? latestApproved.phoneNumber,
                  status: latestApproved.status,
                  createdAt: latestApproved.createdAt,
                };

          return {
            ...syncedApproved,
            phoneNumber:
              existingUser?.phoneNumber ?? syncedApproved.phoneNumber,
            alreadyRequested: true,
          };
        }
      }

      const created = await tx.accessRequest.create({
        data: {
          email,
          fullName: cleanFullName,
          phoneNumber: cleanPhone,
          installationId: cleanInstallationId,
          status: AccessRequestStatus.PENDING,
          userId: existingUser?.id ?? null,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          phoneNumber: true,
          status: true,
          createdAt: true,
        },
      });

      return {
        ...created,
        alreadyRequested: false,
      };
    });
  }

  async getRequestStatus(params: { email?: string; installationId?: string }) {
    const email = params.email?.trim().toLowerCase() || undefined;
    const installationId = params.installationId?.trim() || undefined;
    if (!email && !installationId) {
      throw new BadRequestException(
        'Provide an email or installationId to check request status.',
      );
    }

    const row = await this.prisma.accessRequest.findFirst({
      where: email ? { email } : { installationId },
      orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        email: true,
        fullName: true,
        phoneNumber: true,
        status: true,
        rejectionReason: true,
        reviewedAt: true,
        createdAt: true,
        user: {
          select: {
            phoneNumber: true,
            activationStatus: true,
          },
        },
      },
    });

    if (!row) {
      return { found: false, request: null };
    }

    return {
      found: true,
      request: {
        id: row.id,
        email: row.email,
        fullName: row.fullName,
        phoneNumber: row.user?.phoneNumber ?? row.phoneNumber,
        userActivationStatus: row.user?.activationStatus ?? null,
        status: row.status,
        rejectionReason: row.rejectionReason,
        reviewedAt: row.reviewedAt,
        createdAt: row.createdAt,
      },
    };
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

    if (record.status === ActivationStatus.EXPIRED || record.expiresAt.getTime() <= Date.now()) {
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
    const normalizedEmail = dto.email?.trim().toLowerCase();
    const normalizedPhone = dto.phoneNumber?.trim();

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const record = await tx.activation.findUnique({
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

      if (record.status === ActivationStatus.EXPIRED || record.expiresAt.getTime() <= now.getTime()) {
        await tx.activation.update({
          where: { id: record.id },
          data: { status: ActivationStatus.EXPIRED },
        });
        throw new GoneException('Activation code has expired');
      }

      const targetLookupId = dto.userId
        ? undefined
        : !normalizedPhone && !normalizedEmail && record.userId
          ? record.userId
          : undefined;

      if (!dto.userId && !normalizedPhone && !normalizedEmail && !targetLookupId) {
        throw new BadRequestException(
          'Enter your email or mobile number along with the activation code',
        );
      }

      const user = dto.userId
        ? await tx.user.findUnique({ where: { id: dto.userId } })
        : normalizedPhone
          ? await tx.user.findUnique({ where: { phoneNumber: normalizedPhone } })
          : normalizedEmail
            ? await tx.user.findUnique({ where: { email: normalizedEmail } })
            : await tx.user.findUnique({ where: { id: targetLookupId! } });

      if (!user) {
        throw new NotFoundException('Target user not found');
      }

      if (user.activationStatus === ActivationStatus.SUSPENDED) {
        throw new ForbiddenException('Account is suspended. Contact an administrator.');
      }

      if (record.userId && record.userId !== user.id) {
        throw new ConflictException('Activation code is bound to another user');
      }

      if (normalizedEmail && user.email?.toLowerCase() !== normalizedEmail) {
        throw new ConflictException('Activation code does not match this email');
      }

      if (normalizedPhone && user.phoneNumber !== normalizedPhone) {
        throw new ConflictException('Activation code does not match this mobile number');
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
        throw new ConflictException('Activation code has already been claimed');
      }

      const pinSetupToken = randomBytes(32).toString('hex');
      const pinSetupTokenHash = createHash('sha256')
        .update(pinSetupToken)
        .digest('hex');
      const pinSetupExpiresAt = new Date(now.getTime() + 15 * 60 * 1000);

      // Transition USED -> ACTIVATED and activate user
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
        data: { activationStatus: ActivationStatus.ACTIVATED },
      });

      return {
        ...activated,
        pinSetupToken,
        phoneNumber: user.phoneNumber,
        email: user.email ?? null,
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
        activationStatus: latest?.status ?? 'UNACTIVATED',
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
        }
      }

      return {
        revokedCount,
        revokedAt: now,
      };
    });
  }
}
