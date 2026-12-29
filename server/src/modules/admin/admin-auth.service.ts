import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ActivationStatus, Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminLoginDto } from './dto/admin.dto';

const ADMIN_MAX_FAILED_ATTEMPTS = 5;

@Injectable()
export class AdminAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AdminAuditService,
  ) {}

  private getLockoutMinutes(): number {
    return this.configService.get<number>('app.pinLockoutMinutes') ?? 5;
  }

  async login(dto: AdminLoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user || user.role !== UserRole.ACTIVATION_ADMIN || !user.passwordHash) {
      await this.auditService.record({
        adminUserId: user?.role === UserRole.ACTIVATION_ADMIN ? user.id : null,
        adminIdentifier: email,
        actionType: 'ADMIN_LOGIN',
        targetType: 'AUTH_SESSION',
        outcome: 'FAILURE',
        metadata: { reason: 'Invalid credentials or non-admin role' },
      });
      throw new UnauthorizedException('Invalid administrator credentials');
    }

    if (user.activationStatus !== ActivationStatus.ACTIVATED) {
      await this.auditService.record({
        adminUserId: user.id,
        adminIdentifier: email,
        actionType: 'ADMIN_LOGIN',
        targetType: 'AUTH_SESSION',
        outcome: 'FAILURE',
        metadata: { reason: 'Administrator account inactive' },
      });
      throw new ForbiddenException('Administrator account is not active');
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      const remainingSeconds = Math.ceil(
        (user.lockedUntil.getTime() - now.getTime()) / 1000,
      );
      await this.auditService.record({
        adminUserId: user.id,
        adminIdentifier: email,
        actionType: 'ADMIN_LOGIN',
        targetType: 'AUTH_SESSION',
        outcome: 'FAILURE',
        metadata: { reason: 'Account locked', remainingSeconds },
      });
      throw new HttpException(
        `Administrator account temporarily locked. Try again in ${remainingSeconds}s`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isMatch) {
      const lockoutMinutes = this.getLockoutMinutes();
      const updated = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const inc = await tx.user.update({
            where: { id: user.id },
            data: { failedPinAttempts: { increment: 1 } },
            select: { failedPinAttempts: true },
          });
          if (inc.failedPinAttempts >= ADMIN_MAX_FAILED_ATTEMPTS) {
            await tx.user.update({
              where: { id: user.id },
              data: {
                lockedUntil: new Date(
                  now.getTime() + lockoutMinutes * 60 * 1000,
                ),
              },
            });
          }
          return inc;
        },
      );

      await this.auditService.record({
        adminUserId: user.id,
        adminIdentifier: email,
        actionType: 'ADMIN_LOGIN',
        targetType: 'AUTH_SESSION',
        outcome: 'FAILURE',
        metadata: { attempts: updated.failedPinAttempts },
      });

      if (updated.failedPinAttempts >= ADMIN_MAX_FAILED_ATTEMPTS) {
        throw new HttpException(
          `Maximum login attempts exceeded. Account locked for ${lockoutMinutes} minutes.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      throw new UnauthorizedException('Invalid administrator credentials');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedPinAttempts: 0,
        lockedUntil: null,
      },
    });

    const sessionId = randomUUID();
    const token = await this.jwtService.signAsync({
      sub: user.id,
      sid: sessionId,
      phoneNumber: user.phoneNumber,
      role: user.role,
    });

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const decoded = this.jwtService.decode(token) as { exp?: number } | null;
    const expiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(now.getTime() + 60 * 60 * 1000);

    await this.prisma.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await this.auditService.record({
      adminUserId: user.id,
      adminIdentifier: email,
      actionType: 'ADMIN_LOGIN',
      targetType: 'AUTH_SESSION',
      targetId: sessionId,
      outcome: 'SUCCESS',
    });

    return {
      accessToken: token,
      expiresAt: expiresAt.toISOString(),
      admin: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
      },
    };
  }

  async getAdminProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        activationStatus: true,
        createdAt: true,
      },
    });

    if (!user || user.role !== UserRole.ACTIVATION_ADMIN) {
      throw new ForbiddenException('Administrator role required');
    }

    return user;
  }

  async logout(userId: string, sessionId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phoneNumber: true },
    });

    await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.auditService.record({
      adminUserId: userId,
      adminIdentifier: user?.email ?? user?.phoneNumber ?? userId,
      actionType: 'ADMIN_LOGOUT',
      targetType: 'AUTH_SESSION',
      targetId: sessionId,
      outcome: 'SUCCESS',
    });

    return { loggedOut: true };
  }
}

