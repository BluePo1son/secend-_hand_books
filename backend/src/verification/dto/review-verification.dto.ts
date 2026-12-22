import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';

export class ReviewVerificationDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 300)
  reason?: string;
}

