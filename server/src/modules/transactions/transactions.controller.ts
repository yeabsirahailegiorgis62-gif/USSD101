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
import { AccountsService } from '../accounts/accounts.service';
import {
  ExecuteTransferDto,
  ResolveRecipientDto,
} from './dto/transaction.dto';
import { TransactionsService } from './transactions.service';

@Controller('transactions')
@UseGuards(JwtAuthGuard)
export class TransactionsController {
  constructor(
    private readonly transactionsService: TransactionsService,
    private readonly accountsService: AccountsService,
  ) {}

  @Get()
  async listMyTransactions(@CurrentUser() user: AuthenticatedUser) {
    const transactions = await this.transactionsService.listUserTransactions(
      user.userId,
    );
    return okResponse('Transactions retrieved', transactions);
  }

  @Get(':id/receipt')
  async getReceipt(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const receipt = await this.transactionsService.getReceiptForUser(
      id,
      user.userId,
    );
    return okResponse('Receipt retrieved', receipt);
  }

  @Post('resolve-recipient')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async resolveRecipient(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ResolveRecipientDto,
  ) {
    if (dto.sourceAccountId) {
      await this.accountsService.getAccountForUser(
        dto.sourceAccountId,
        user.userId,
      );
    }

    if (dto.recipientFullName !== undefined) {
      this.transactionsService.validateRecipientNameInput(dto.recipientFullName);
    }

    const destination =
      await this.transactionsService.resolveTransferDestination(
        dto.accountNumber,
        dto.sourceAccountId,
      );

    return okResponse('Transfer destination accepted', {
      eligible: true,
      destinationType: destination.destinationType,
      isExternal: destination.isExternal,
      accountNumber: destination.accountNumber,
      accountType: destination.accountType,
      currency: destination.currency,
    });
  }

  @Post('transfer')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async executeTransfer(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ExecuteTransferDto,
  ) {
    const result = await this.transactionsService.executeTransfer({
      userId: user.userId,
      pendingTransferId: dto.pendingTransferId,
      idempotencyKey: dto.idempotencyKey,
      pin: dto.pin,
    });
    return okResponse('Transfer completed successfully', result);
  }
}

