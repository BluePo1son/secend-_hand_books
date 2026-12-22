import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';

export class SubmitVerificationDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(5, 500)
  statement?: string;
}

