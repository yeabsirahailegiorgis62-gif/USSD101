import { Module } from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AccountsModule } from '../accounts/accounts.module';
import { ActivationModule } from '../activation/activation.module';
import { AdminAuditService } from './admin-audit.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [ActivationModule, AccountsModule],
  controllers: [AdminAuthController, AdminController],
  providers: [AdminService, AdminAuthService, AdminAuditService, RolesGuard],
  exports: [AdminAuditService],
})
export class AdminModule {}

