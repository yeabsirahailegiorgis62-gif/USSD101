import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trimEmptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class AdminLoginDto {
  @IsEmail({}, { message: 'Valid administrator email is required' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @MaxLength(128)
  password!: string;
}

export class PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CustomerListQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'ACTIVATED', 'SUSPENDED', 'REVOKED', 'EXPIRED'])
  status?: string;
}

export class UpdateCustomerStatusDto {
  @IsIn(['ACTIVATED', 'SUSPENDED'])
  status!: 'ACTIVATED' | 'SUSPENDED';

  @IsString()
  @IsNotEmpty({ message: 'Reason for status change is required' })
  @MaxLength(200)
  reason!: string;
}

export class AdminGenerateActivationDto {
  @IsOptional()
  @IsUUID('4')
  userId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  ttlHours?: number;
}

export class AdminActivationListQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([
    'GENERATED',
    'AVAILABLE',
    'USED',
    'ACTIVATED',
    'EXPIRED',
    'REVOKED',
    'PENDING',
  ])
  status?: string;
}

export class AdminRevokeActivationDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsOptional()
  @IsBoolean()
  revokeUser?: boolean;
}

export class AdminAccountListQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: 'true' | 'false';
}

export class AccountAdjustmentDto {
  @IsIn(['CREDIT', 'DEBIT'])
  adjustmentType!: 'CREDIT' | 'DEBIT';

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+(\.\d{1,2})?$/, {
    message: 'Amount must be a positive decimal with up to 2 decimal places',
  })
  amount!: string;

  @IsString()
  @IsNotEmpty({ message: 'Adjustment reason is required' })
  @MaxLength(200)
  reason!: string;

  @IsString()
  @IsNotEmpty({ message: 'Idempotency key is required' })
  @MaxLength(128)
  idempotencyKey!: string;
}

export class AdminTransactionListQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([
    'PENDING',
    'PROCESSING',
    'SUCCESS',
    'COMPLETED',
    'FAILED',
    'REVERSED',
  ])
  status?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class AdminMessageListQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  isRead?: 'true' | 'false';
}

export class AdminAuditLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  actionType?: string;

  @IsOptional()
  @IsIn(['SUCCESS', 'FAILURE'])
  outcome?: 'SUCCESS' | 'FAILURE';
}

export class AdminAccessRequestListQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED'])
  status?: string;
}

export class ApproveAccessRequestDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  ttlHours?: number;

  @Transform(trimEmptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/, {
    message: 'Initial balance must be a valid non-negative amount with up to 2 decimals',
  })
  initialBalance?: string;
}

export class RejectAccessRequestDto {
  @Transform(trimEmptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

