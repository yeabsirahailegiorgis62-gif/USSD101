import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class SetupPinDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^09\d{8}$/, {
    message: 'Phone number must be a valid 10-digit number starting with 09',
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
  @Transform(emptyToUndefined)
  @ValidateIf((o: VerifyPinDto) => !o.email || o.phoneNumber !== undefined)
  @IsString()
  @IsNotEmpty()
  @Matches(/^09\d{8}$/, {
    message: 'Phone number must be a valid 10-digit number starting with 09',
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

