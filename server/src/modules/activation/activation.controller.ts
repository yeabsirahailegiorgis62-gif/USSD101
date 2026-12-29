import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { okResponse } from '../../common/dto/api-response.dto';
import { AdminAuthGuard } from '../../common/guards/admin-auth.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ActivationService } from './activation.service';
import {
  ActivateDto,
  GenerateActivationDto,
  RequestAccessDto,
  RevokeActivationDto,
  VerifyActivationDto,
} from './dto/activation.dto';

@Controller('activation')
export class ActivationController {
  constructor(private readonly activationService: ActivationService) {}

  @Post('request')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async requestAccess(@Body() dto: RequestAccessDto) {
    const result = await this.activationService.requestAccess(dto);
    return okResponse('Access request submitted', result);
  }

  @Get('request-status')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async requestStatus(
    @Query('email') email?: string,
    @Query('installationId') installationId?: string,
  ) {
    const result = await this.activationService.getRequestStatus({
      email,
      installationId,
    });
    return okResponse('Access request status retrieved', result);
  }

  @Post('generate')
  @UseGuards(AdminAuthGuard)
  async generate(
    @Body() dto: GenerateActivationDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.activationService.generateCode(dto, admin.userId);
    return okResponse('Activation code generated', result);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async verify(@Body() dto: VerifyActivationDto) {
    const result = await this.activationService.verifyCode(dto);
    return okResponse('Activation code is valid', result);
  }

  @Post('activate')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async activate(@Body() dto: ActivateDto) {
    const result = await this.activationService.activate(dto);
    return okResponse('Activation successful', result);
  }

  @Get('installation-status')
  async installationStatus(@Query('installationId') installationId?: string) {
    const result =
      await this.activationService.getInstallationStatus(installationId);
    return okResponse('Installation activation status retrieved', result);
  }

  @Get('status')
  @UseGuards(JwtAuthGuard)
  async status(@CurrentUser() user: AuthenticatedUser) {
    const result = await this.activationService.getStatusForUser(user.userId);
    return okResponse('Activation status retrieved', result);
  }

  @Get('admin/history')
  @UseGuards(AdminAuthGuard)
  async adminHistory(@Query('userId') userId?: string) {
    const result = await this.activationService.getAdminOverview(userId);
    return okResponse('Activation history retrieved', result);
  }

  @Post('revoke')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AdminAuthGuard)
  async revoke(@Body() dto: RevokeActivationDto) {
    const result = await this.activationService.revoke(dto);
    return okResponse('Activation revoked', result);
  }
}

