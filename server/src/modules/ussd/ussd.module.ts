import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { BeneficiariesModule } from '../beneficiaries/beneficiaries.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { UsersModule } from '../users/users.module';
import { UssdMenuService } from './ussd-menu.service';
import { UssdSessionService } from './ussd-session.service';
import { UssdController } from './ussd.controller';
import { UssdService } from './ussd.service';

@Module({
  imports: [
    AccountsModule,
    TransactionsModule,
    BeneficiariesModule,
    UsersModule,
  ],
  controllers: [UssdController],
  providers: [UssdService, UssdSessionService, UssdMenuService],
  exports: [UssdService],
})
export class UssdModule {}

