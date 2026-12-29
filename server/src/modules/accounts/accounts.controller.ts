import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { AccountsService } from './accounts.service';
import {
  CustomerDemoAdjustmentDto,
  CustomerSetDemoBalanceDto,
  UpdateAccountStatusDto,
} from './dto/account.dto';

@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  async listMyAccounts(@CurrentUser() user: AuthenticatedUser) {
    const accounts = await this.accountsService.listUserAccounts(user.userId);
    return okResponse('Accounts retrieved', accounts);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async getAccount(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const account = await this.accountsService.getAccountForUser(id, user.userId);
    return okResponse('Account details retrieved', account);
  }

  @Post(':id/demo-adjustment')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  async adjustOwnDemoBalance(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CustomerDemoAdjustmentDto,
  ) {
    const result = await this.accountsService.adjustCustomerDemoBalance(
      id,
      user.userId,
      dto,
    );
    return okResponse('Account balance adjusted with ledger record', result);
  }

  @Patch(':id/demo-balance')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  async setOwnDemoBalance(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CustomerSetDemoBalanceDto,
  ) {
    const result = await this.accountsService.setCustomerDemoBalance(
      id,
      user.userId,
      dto,
    );
    return okResponse('Account balance updated with ledger record', result);
  }

  @Patch(':id/status')
  @UseGuards(AdminAuthGuard)
  async updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAccountStatusDto,
  ) {
    const updated = await this.accountsService.updateAccountStatus(id, dto);
    return okResponse('Account status updated', updated);
  }
}

