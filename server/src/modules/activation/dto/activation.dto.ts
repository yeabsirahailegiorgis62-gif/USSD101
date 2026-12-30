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
import {
  ETHIOPIAN_MOBILE_REGEX,
  transformEthiopianPhone,
} from '../../../common/utils/phone';

const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class GenerateActivationDto {
  @Transform(transformEthiopianPhone)
  @IsOptional()
  @IsString()
  @Matches(ETHIOPIAN_MOBILE_REGEX, {
    message:
      'Phone number must be a valid 10-digit Ethiopian number (09XXXXXXXX or 07XXXXXXXX)',
  })
  phoneNumber?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fullName?: string;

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
  @Transform(transformEthiopianPhone)
  @IsOptional()
  @IsString()
  @Matches(ETHIOPIAN_MOBILE_REGEX, {
    message:
      'Phone number must be a valid 10-digit Ethiopian number (09XXXXXXXX or 07XXXXXXXX)',
  })
  phoneNumber?: string;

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

  @Transform(transformEthiopianPhone)
  @IsOptional()
  @IsString()
  @Matches(ETHIOPIAN_MOBILE_REGEX, {
    message:
      'Phone number must be a valid 10-digit Ethiopian number (09XXXXXXXX or 07XXXXXXXX)',
  })
  phoneNumber?: string;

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
