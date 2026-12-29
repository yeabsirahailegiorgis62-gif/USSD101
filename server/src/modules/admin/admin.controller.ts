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
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { okResponse } from '../../common/dto/api-response.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminAuditService } from './admin-audit.service';
import { AdminService } from './admin.service';
import {
  AccountAdjustmentDto,
  AdminAccessRequestListQueryDto,
  AdminAccountListQueryDto,
  AdminActivationListQueryDto,
  AdminAuditLogQueryDto,
  AdminGenerateActivationDto,
  AdminMessageListQueryDto,
  AdminRevokeActivationDto,
  AdminTransactionListQueryDto,
  ApproveAccessRequestDto,
  CustomerListQueryDto,
  RejectAccessRequestDto,
  UpdateCustomerStatusDto,
} from './dto/admin.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ACTIVATION_ADMIN)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly auditService: AdminAuditService,
  ) {}

  @Get('dashboard')
  async getDashboard() {
    const stats = await this.adminService.getDashboardStats();
    return okResponse('Admin dashboard overview retrieved', stats);
  }

  @Get('customers')
  async listCustomers(@Query() query: CustomerListQueryDto) {
    const result = await this.adminService.listCustomers(query);
    return okResponse('Customers retrieved', result);
  }

  @Get('customers/:id')
  async getCustomer(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.adminService.getCustomerDetail(id);
    return okResponse('Customer details retrieved', result);
  }

  @Patch('customers/:id/status')
  async updateCustomerStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCustomerStatusDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.adminService.updateCustomerStatus(
      id,
      dto,
      admin.userId,
    );
    return okResponse('Customer status updated', result);
  }

  @Get('activations')
  async listActivations(@Query() query: AdminActivationListQueryDto) {
    const result = await this.adminService.listActivations(query);
    return okResponse('Activations retrieved', result);
  }

  @Post('activations/generate')
  async generateActivation(
    @Body() dto: AdminGenerateActivationDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.adminService.generateActivation(
      dto,
      admin.userId,
    );
    return okResponse('Activation code generated', result);
  }

  @Post('activations/:id/revoke')
  @HttpCode(HttpStatus.OK)
  async revokeActivation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdminRevokeActivationDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.adminService.revokeActivation(
      id,
      dto,
      admin.userId,
    );
    return okResponse('Activation revoked', result);
  }

  @Get('access-requests')
  async listAccessRequests(@Query() query: AdminAccessRequestListQueryDto) {
    const result = await this.adminService.listAccessRequests(query);
    return okResponse('Access requests retrieved', result);
  }

  @Post('access-requests/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approveAccessRequest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ApproveAccessRequestDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.adminService.approveAccessRequest(
      id,
      dto,
      admin.userId,
    );
    return okResponse('Access request approved and activation key issued', result);
  }

  @Post('access-requests/:id/reject')
  @HttpCode(HttpStatus.OK)
  async rejectAccessRequest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectAccessRequestDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.adminService.rejectAccessRequest(
      id,
      dto,
      admin.userId,
    );
    return okResponse('Access request rejected', result);
  }

  @Get('accounts')
  async listAccounts(@Query() query: AdminAccountListQueryDto) {
    const result = await this.adminService.listAccounts(query);
    return okResponse('Accounts retrieved', result);
  }

  @Get('accounts/:id')
  async getAccount(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.adminService.getAccountDetail(id);
    return okResponse('Account details retrieved', result);
  }

  @Post('accounts/:id/adjust')
  @HttpCode(HttpStatus.OK)
  async adjustAccount(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AccountAdjustmentDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.adminService.adjustAccountBalance(
      id,
      dto,
      admin.userId,
    );
    return okResponse('Account balance adjusted with audit trail', result);
  }

  @Get('transactions')
  async listTransactions(@Query() query: AdminTransactionListQueryDto) {
    const result = await this.adminService.listTransactions(query);
    return okResponse('Transactions retrieved', result);
  }

  @Get('transactions/:id')
  async getTransaction(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.adminService.getTransactionDetail(id);
    return okResponse('Transaction details retrieved', result);
  }

  @Get('messages')
  async listMessages(@Query() query: AdminMessageListQueryDto) {
    const result = await this.adminService.listMessages(query);
    return okResponse('Messages retrieved', result);
  }

  @Get('audit-logs')
  async listAuditLogs(@Query() query: AdminAuditLogQueryDto) {
    const result = await this.auditService.listLogs(query);
    return okResponse('Audit logs retrieved', result);
  }
}

