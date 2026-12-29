import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class ResolveRecipientDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^(?:\d{13}|0[79]\d{8})$/, {
    message:
      'Recipient target must be a 13-digit account number or 09XXXXXXXX / 07XXXXXXXX mobile number',
  })
  accountNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  recipientFullName?: string;

  @IsOptional()
  @IsUUID('4')
  sourceAccountId?: string;
}

export class ExecuteTransferDto {
  @IsUUID('4', { message: 'Valid pendingTransferId is required' })
  pendingTransferId!: string;

  @IsString()
  @IsNotEmpty({ message: 'Idempotency key is required' })
  @MaxLength(128)
  idempotencyKey!: string;

  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be exactly 4 digits' })
  pin!: string;
}

