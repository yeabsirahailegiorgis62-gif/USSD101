import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import appConfig from './config/app.config';
import { DatabaseModule } from './database/database.module';
import { ActivationModule } from './modules/activation/activation.module';
import { UsersModule } from './modules/users/users.module';
import { AuthenticationModule } from './modules/authentication/authentication.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { TransactionsModule } from './modules/transactions/transactions.module';
import { BeneficiariesModule } from './modules/beneficiaries/beneficiaries.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UssdModule } from './modules/ussd/ussd.module';
import { AdminModule } from './modules/admin/admin.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 180,
      },
    ]),
    DatabaseModule,
    ActivationModule,
    UsersModule,
    AuthenticationModule,
    AccountsModule,
    TransactionsModule,
    BeneficiariesModule,
    NotificationsModule,
    UssdModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}

