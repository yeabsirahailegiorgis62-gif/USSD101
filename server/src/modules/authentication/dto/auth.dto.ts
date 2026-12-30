import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import {
  ETHIOPIAN_MOBILE_REGEX,
  transformEthiopianPhone,
} from '../../../common/utils/phone';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class SetupPinDto {
  @Transform(transformEthiopianPhone)
  @IsString()
  @IsNotEmpty()
  @Matches(ETHIOPIAN_MOBILE_REGEX, {
    message:
      'Phone number must be a valid 10-digit Ethiopian number (09XXXXXXXX or 07XXXXXXXX)',
  })
  phoneNumber!: string;

  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be exactly 4 digits' })
  pin!: string;

  @IsString()
  @IsNotEmpty({ message: 'PIN setup proof token is required' })
  pinSetupToken!: string;
}

export class VerifyPinDto {
  @Transform(transformEthiopianPhone)
  @ValidateIf((o: VerifyPinDto) => !o.email || o.phoneNumber !== undefined)
  @IsString()
  @IsNotEmpty()
  @Matches(ETHIOPIAN_MOBILE_REGEX, {
    message:
      'Phone number must be a valid 10-digit Ethiopian number (09XXXXXXXX or 07XXXXXXXX)',
  })
  phoneNumber?: string;

  @Transform(emptyToUndefined)
  @ValidateIf((o: VerifyPinDto) => !o.phoneNumber || o.email !== undefined)
  @IsEmail({}, { message: 'Valid email address is required' })
  email?: string;

  @IsString()
  @Matches(/^\d{4}$/, { message: 'PIN must be exactly 4 digits' })
  pin!: string;
}

export class ChangePinDto {
  @IsString()
  @Matches(/^\d{4}$/, { message: 'Current PIN must be exactly 4 digits' })
  currentPin!: string;

  @IsString()
  @Matches(/^\d{4}$/, { message: 'New PIN must be exactly 4 digits' })
  newPin!: string;
}
