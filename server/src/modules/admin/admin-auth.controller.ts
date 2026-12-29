import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { okResponse } from '../../common/dto/api-response.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminAuthService } from './admin-auth.service';
import { AdminLoginDto } from './dto/admin.dto';

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly adminAuthService: AdminAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async login(@Body() dto: AdminLoginDto) {
    const result = await this.adminAuthService.login(dto);
    return okResponse('Administrator login successful', result);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ACTIVATION_ADMIN)
  async getMe(@CurrentUser() admin: AuthenticatedUser) {
    const profile = await this.adminAuthService.getAdminProfile(admin.userId);
    return okResponse('Administrator profile retrieved', profile);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ACTIVATION_ADMIN)
  async logout(@CurrentUser() admin: AuthenticatedUser) {
    const result = await this.adminAuthService.logout(
      admin.userId,
      admin.sessionId,
    );
    return okResponse('Administrator logged out', result);
  }
}

