import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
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

const trimLowerEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RequestAccessDto {
  @Transform(trimLowerEmail)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(160)
  email!: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fullName?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^09\d{8}$/, {
    message: 'Mobile number must be a valid 10-digit Ethiopian number starting with 09',
  })
  phoneNumber?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(128)
  installationId?: string;
}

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
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z0-9-]{6,32}$/i, {
    message: 'Activation code must be 6 to 32 alphanumeric/hyphen characters',
  })
  activationCode!: string;
}

export class ActivateDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z0-9-]{6,32}$/i, {
    message: 'Activation code must be 6 to 32 alphanumeric/hyphen characters',
  })
  activationCode!: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @Transform(({ value }) => {
    const cleaned = emptyToUndefined({ value });
    return typeof cleaned === 'string' ? cleaned.toLowerCase() : cleaned;
  })
  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(160)
  email?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^09\d{8}$/, {
    message: 'Phone number must be a valid 10-digit Ethiopian mobile number starting with 09',
  })
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  installationId?: string;
}

export class RevokeActivationDto {
  @IsOptional()
  @IsUUID()
  activationId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsBoolean()
  revokeUser?: boolean;
}

