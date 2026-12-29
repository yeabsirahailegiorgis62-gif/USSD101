import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { okResponse } from '../../common/dto/api-response.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthenticationService } from './authentication.service';
import { ChangePinDto, SetupPinDto, VerifyPinDto } from './dto/auth.dto';

@Controller('auth')
export class AuthenticationController {
  constructor(private readonly authService: AuthenticationService) {}

  @Post('pin/setup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async setupPin(@Body() dto: SetupPinDto) {
    const result = await this.authService.setupPin(dto);
    return okResponse('PIN configured successfully', result);
  }

  @Post('pin/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async verifyPin(@Body() dto: VerifyPinDto) {
    const result = await this.authService.verifyPin(dto);
    return okResponse('Authentication successful', result);
  }

  @Post('pin/change')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  async changePin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePinDto,
  ) {
    const result = await this.authService.changePin(
      user.userId,
      dto,
      user.sessionId,
    );
    return okResponse('PIN changed successfully', result);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async logout(@CurrentUser() user: AuthenticatedUser) {
    const result = await this.authService.logout(user.sessionId);
    return okResponse('Logged out successfully', result);
  }
}

