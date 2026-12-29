import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class StartUssdSessionDto {
  @IsString()
  @IsNotEmpty({ message: 'USSD code is required' })
  @MaxLength(32)
  code!: string;
}

export class SubmitUssdInputDto {
  @IsUUID('4', { message: 'Valid sessionId is required' })
  sessionId!: string;

  @IsString()
  @MaxLength(64)
  input!: string;
}

export class CancelUssdSessionDto {
  @IsUUID('4', { message: 'Valid sessionId is required' })
  sessionId!: string;
}

