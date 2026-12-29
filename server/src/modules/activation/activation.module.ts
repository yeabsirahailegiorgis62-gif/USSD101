import { Module } from '@nestjs/common';
import { AdminAuthGuard } from '../../common/guards/admin-auth.guard';
import { ActivationController } from './activation.controller';
import { ActivationService } from './activation.service';

@Module({
  controllers: [ActivationController],
  providers: [ActivationService, AdminAuthGuard],
  exports: [ActivationService],
})
export class ActivationModule {}
