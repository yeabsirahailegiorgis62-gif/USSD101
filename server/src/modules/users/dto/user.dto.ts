import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import {
  ETHIOPIAN_MOBILE_REGEX,
  transformEthiopianPhone,
} from '../../../common/utils/phone';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  fullName?: string;

  @Transform(transformEthiopianPhone)
  @IsOptional()
  @IsString()
  @Matches(ETHIOPIAN_MOBILE_REGEX, {
    message:
      'Phone number must be a valid 10-digit Ethiopian number (09XXXXXXXX or 07XXXXXXXX)',
  })
  phoneNumber?: string;
}
