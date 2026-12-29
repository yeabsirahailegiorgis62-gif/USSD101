import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import { timingSafeEqual } from 'node:crypto';
import { Request } from 'express';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

/**
 * Authorizes Activation Administrator operations via either:
 * 1. An authenticated JWT session with role === ACTIVATION_ADMIN, OR
 * 2. A valid environment-configured `x-admin-key` header (constant-time compared).
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService,
    private readonly jwtAuthGuard: JwtAuthGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();

    const adminKeyHeader = request.headers['x-admin-key'];
    if (typeof adminKeyHeader === 'string' && adminKeyHeader.length > 0) {
      const allowApiKey =
        this.configService.get<boolean>('app.allowAdminApiKey') ?? false;
      if (!allowApiKey) {
        throw new ForbiddenException(
          'Static admin API key authentication is disabled; use an ACTIVATION_ADMIN JWT session',
        );
      }
      const configuredKey =
        this.configService.get<string>('app.activationAdminKey') ?? '';
      if (!configuredKey) {
        throw new ForbiddenException('Admin key authentication is not configured');
      }
      const providedBuf = Buffer.from(adminKeyHeader, 'utf8');
      const expectedBuf = Buffer.from(configuredKey, 'utf8');
      if (
        providedBuf.length === expectedBuf.length &&
        timingSafeEqual(providedBuf, expectedBuf)
      ) {
        request.user = {
          userId: 'system-activation-admin',
          sessionId: 'admin-key',
          phoneNumber: 'admin',
          role: UserRole.ACTIVATION_ADMIN,
        };
        return true;
      }
      throw new UnauthorizedException('Invalid administrator key');
    }

    const isJwtValid = await this.jwtAuthGuard.canActivate(context);
    if (!isJwtValid || request.user?.role !== UserRole.ACTIVATION_ADMIN) {
      throw new ForbiddenException('Activation administrator role required');
    }

    return true;
  }
}

