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

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class RequestAccessDto {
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
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z0-9-]{6,32}$/i, {
    message: 'Activation code must be 6 to 32 alphanumeric/hyphen characters',
  })
  activationCode!: string;
}

export class ActivateDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z0-9-]{6,32}$/i, {
    message: 'Activation code must be 6 to 32 alphanumeric/hyphen characters',
  })
  activationCode!: string;

  @IsOptional()
  @IsUUID()
  userId?: string;

  @Transform(emptyToUndefined)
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

