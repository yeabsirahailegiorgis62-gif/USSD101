import { IsOptional, IsString, Length, Matches } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  fullName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^09\d{8}$/, {
    message: 'Phone number must be a valid 10-digit number starting with 09',
  })
  phoneNumber?: string;
}

