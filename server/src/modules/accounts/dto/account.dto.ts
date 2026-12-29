import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateAccountStatusDto {
  @IsBoolean()
  isActive!: boolean;
}

export class CustomerDemoAdjustmentDto {
  @IsIn(['CREDIT', 'DEBIT'])
  adjustmentType!: 'CREDIT' | 'DEBIT';

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+(\.\d{1,2})?$/, {
    message: 'Amount must be a positive decimal with up to 2 decimal places',
  })
  amount!: string;

  @IsString()
  @IsNotEmpty({ message: 'Reason is required for balance adjustment' })
  @MaxLength(200)
  reason!: string;

  @IsString()
  @IsNotEmpty({ message: 'Idempotency key is required' })
  @MaxLength(128)
  idempotencyKey!: string;
}

export class CustomerSetDemoBalanceDto {
  @IsString()
  @IsNotEmpty({ message: 'New balance is required' })
  @Matches(/^\d+(\.\d{1,2})?$/, {
    message:
      'New balance must be a non-negative decimal with up to 2 decimal places',
  })
  newBalance!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsString()
  @IsNotEmpty({ message: 'Idempotency key is required' })
  @MaxLength(128)
  idempotencyKey!: string;
}

