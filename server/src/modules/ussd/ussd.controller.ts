import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
import {
  CancelUssdSessionDto,
  StartUssdSessionDto,
  SubmitUssdInputDto,
} from './dto/ussd.dto';
import { UssdService } from './ussd.service';

@Controller('ussd')
@UseGuards(JwtAuthGuard)
export class UssdController {
  constructor(private readonly ussdService: UssdService) {}

  @Post('session/start')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 40, ttl: 60000 } })
  async startSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartUssdSessionDto,
  ) {
    const result = await this.ussdService.startSession(user.userId, dto.code);
    return okResponse('USSD session started', result);
  }

  @Post('session/input')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  async submitInput(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SubmitUssdInputDto,
  ) {
    const result = await this.ussdService.submitInput(
      user.userId,
      dto.sessionId,
      dto.input,
    );
    return okResponse('USSD input processed', result);
  }

  @Post('session/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelUssdSessionDto,
  ) {
    const result = await this.ussdService.cancelSession(
      user.userId,
      dto.sessionId,
    );
    return okResponse('USSD session cancelled', result);
  }

  @Get('session/:sessionId')
  async getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
  ) {
    const result = await this.ussdService.getSession(user.userId, sessionId);
    return okResponse('USSD session retrieved', result);
  }
}
