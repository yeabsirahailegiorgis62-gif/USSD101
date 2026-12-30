import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const normalizeCodeInput = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value.replace(/[\s-]+/g, '').trim().toUpperCase()
    : value;

export class GenerateActivationDto {
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  ttlHours?: number;
}

export class VerifyActivationDto {
  @Transform(normalizeCodeInput)
  @IsString()
  @IsNotEmpty({ message: 'Activation code is required' })
  @Matches(/^[A-Z0-9]{8}$/, {
    message: 'Activation code must be 8 alphanumeric characters',
  })
  activationCode!: string;
}

export class ActivateDto {
  @Transform(normalizeCodeInput)
  @IsString()
  @IsNotEmpty({ message: 'Activation code is required' })
  @Matches(/^[A-Z0-9]{8}$/, {
    message: 'Activation code must be 8 alphanumeric characters',
  })
  activationCode!: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(128)
  installationId?: string;
}

export class SyncCredentialDto {
  @IsString()
  @IsNotEmpty({ message: 'Activation credential is required' })
  @MaxLength(2048)
  activationCredential!: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(128)
  installationId?: string;
}

export class RevokeActivationDto {
  @IsOptional()
  @IsUUID()
  activationId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsOptional()
  @IsBoolean()
  revokeUser?: boolean;
}
