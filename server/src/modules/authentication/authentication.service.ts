import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ActivationStatus, Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { ChangePinDto, SetupPinDto, VerifyPinDto } from './dto/auth.dto';

@Injectable()
export class AuthenticationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private getSaltRounds(): number {
    return this.configService.get<number>('app.bcryptSaltRounds') ?? 10;
  }

  private getMaxFailedAttempts(): number {
    return this.configService.get<number>('app.pinMaxFailedAttempts') ?? 3;
  }

  private getLockoutMinutes(): number {
    return this.configService.get<number>('app.pinLockoutMinutes') ?? 5;
  }

  private ensureNotLocked(lockedUntil: Date | null, now: Date): void {
    if (lockedUntil && lockedUntil.getTime() > now.getTime()) {
      const remainingSeconds = Math.ceil(
        (lockedUntil.getTime() - now.getTime()) / 1000,
      );
      throw new HttpException(
        `PIN temporarily locked due to failed attempts. Try again in ${remainingSeconds}s`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Atomically increments failedPinAttempts inside a transaction so concurrent
   * wrong-PIN requests cannot bypass the lockout threshold.
   */
  private async recordFailedPinAttempt(
    userId: string,
    now: Date,
    errorPrefix = 'Invalid PIN',
    mismatchErrorType: 'unauthorized' | 'bad_request' = 'unauthorized',
  ): Promise<never> {
    const maxAttempts = this.getMaxFailedAttempts();
    const lockoutMinutes = this.getLockoutMinutes();

    const updated = await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const incremented = await tx.user.update({
          where: { id: userId },
          data: { failedPinAttempts: { increment: 1 } },
          select: { failedPinAttempts: true },
        });

        if (incremented.failedPinAttempts >= maxAttempts) {
          await tx.user.update({
            where: { id: userId },
            data: {
              lockedUntil: new Date(now.getTime() + lockoutMinutes * 60 * 1000),
            },
          });
        }

        return incremented;
      },
    );

    if (updated.failedPinAttempts >= maxAttempts) {
      throw new HttpException(
        `Maximum PIN attempts exceeded. Account locked for ${lockoutMinutes} minutes.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const message = `${errorPrefix}. ${maxAttempts - updated.failedPinAttempts} attempt(s) remaining.`;
    if (mismatchErrorType === 'bad_request') {
      throw new BadRequestException(message);
    }
    throw new UnauthorizedException(message);
  }

  async setupPin(dto: SetupPinDto) {
    const user = await this.prisma.user.findUnique({
      where: { phoneNumber: dto.phoneNumber },
    });

    if (!user) {
      throw new NotFoundException('User account not found');
    }

    if (user.activationStatus !== ActivationStatus.ACTIVATED) {
      throw new ForbiddenException('User must be activated before setting a PIN');
    }

    if (user.pinHash) {
      throw new ConflictException('PIN is already configured; use change PIN instead');
    }

    const tokenHash = createHash('sha256')
      .update(dto.pinSetupToken.trim())
      .digest('hex');
    const now = new Date();
    const pinHash = await bcrypt.hash(dto.pin, this.getSaltRounds());

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const activation = await tx.activation.findFirst({
        where: {
          userId: user.id,
          status: ActivationStatus.ACTIVATED,
          pinSetupTokenHash: tokenHash,
          pinSetupExpiresAt: { gt: now },
        },
      });

      if (!activation) {
        throw new UnauthorizedException('Invalid or expired PIN setup token');
      }

      // Single-use token consumption
      const consumed = await tx.activation.updateMany({
        where: {
          id: activation.id,
          pinSetupTokenHash: tokenHash,
        },
        data: {
          pinSetupTokenHash: null,
          pinSetupExpiresAt: null,
        },
      });

      if (consumed.count !== 1) {
        throw new UnauthorizedException('PIN setup token has already been used');
      }

      return tx.user.update({
        where: { id: user.id },
        data: {
          pinHash,
          failedPinAttempts: 0,
          lockedUntil: null,
        },
        select: {
          id: true,
          fullName: true,
          phoneNumber: true,
          role: true,
          activationStatus: true,
        },
      });
    });
  }

  async verifyPin(dto: VerifyPinDto) {
    const cleanPhone = dto.phoneNumber?.trim();
    const cleanEmail = dto.email?.trim().toLowerCase();
    if (!cleanPhone && !cleanEmail) {
      throw new BadRequestException('Mobile number or email is required');
    }

    const user = cleanPhone
      ? await this.prisma.user.findUnique({ where: { phoneNumber: cleanPhone } })
      : await this.prisma.user.findUnique({ where: { email: cleanEmail! } });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials or PIN');
    }

    if (user.activationStatus !== ActivationStatus.ACTIVATED) {
      throw new ForbiddenException('Account is not activated');
    }

    if (!user.pinHash) {
      throw new BadRequestException('PIN has not been set up for this user');
    }

    const now = new Date();
    this.ensureNotLocked(user.lockedUntil, now);

    const isMatch = await bcrypt.compare(dto.pin, user.pinHash);
    if (!isMatch) {
      await this.recordFailedPinAttempt(user.id, now);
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

    return {
      accessToken: token,
      expiresAt,
      user: {
        id: user.id,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        role: user.role,
        activationStatus: user.activationStatus,
      },
    };
  }

  async changePin(
    userId: string,
    dto: ChangePinDto,
    currentSessionId?: string,
  ): Promise<{ changed: boolean; revokedOtherSessions: number }> {
    if (dto.currentPin === dto.newPin) {
      throw new BadRequestException('New PIN must be different from current PIN');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.pinHash) {
      throw new NotFoundException('User or PIN configuration not found');
    }

    const now = new Date();
    this.ensureNotLocked(user.lockedUntil, now);

    const isMatch = await bcrypt.compare(dto.currentPin, user.pinHash);
    if (!isMatch) {
      await this.recordFailedPinAttempt(
        user.id,
        now,
        'Current PIN is incorrect',
        'bad_request',
      );
    }

    const newPinHash = await bcrypt.hash(dto.newPin, this.getSaltRounds());

    return this.prisma.$transaction(async (tx) => {
      const lockedUsers = await tx.$queryRaw<
        Array<{ lockedUntil: Date | null }>
      >`
        SELECT "lockedUntil"
        FROM users
        WHERE id = ${userId}
        FOR UPDATE
      `;
      if (!lockedUsers[0]) {
        throw new NotFoundException('User or PIN configuration not found');
      }
      const txNow = new Date();
      this.ensureNotLocked(lockedUsers[0].lockedUntil, txNow);

      if (currentSessionId) {
        const activeSession = await tx.session.findUnique({
          where: { id: currentSessionId },
          select: { id: true, userId: true, revokedAt: true, expiresAt: true },
        });
        if (
          !activeSession ||
          activeSession.userId !== userId ||
          activeSession.revokedAt !== null ||
          activeSession.expiresAt <= txNow
        ) {
          throw new UnauthorizedException('Session is revoked or expired');
        }
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          pinHash: newPinHash,
          failedPinAttempts: 0,
          lockedUntil: null,
        },
      });

      const revoked = await tx.session.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
        },
        data: {
          revokedAt: txNow,
        },
      });

      return {
        changed: true,
        revokedOtherSessions: revoked.count,
      };
    });
  }

  async logout(sessionId: string) {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return { loggedOut: true };
  }

  /**
   * Reuses the exact same PIN hash, attempt counter, and temporary lockout
   * policy for USSD banking sessions without issuing a separate auth authority.
   */
  async verifyBankingPinForUser(userId: string, rawPin: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    if (!user) {
      throw new UnauthorizedException('Authentication failed');
    }

    if (user.activationStatus !== ActivationStatus.ACTIVATED) {
      throw new ForbiddenException('Account is not activated');
    }

    if (!user.pinHash) {
      throw new BadRequestException('PIN has not been set up for this user');
    }

    const now = new Date();
    this.ensureNotLocked(user.lockedUntil, now);

    const isMatch = await bcrypt.compare(rawPin, user.pinHash);
    if (!isMatch) {
      await this.recordFailedPinAttempt(user.id, now, 'Invalid Mobile Banking PIN');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedPinAttempts: 0,
        lockedUntil: null,
      },
    });

    return {
      verified: true,
      user: {
        id: user.id,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
      },
    };
  }
}
