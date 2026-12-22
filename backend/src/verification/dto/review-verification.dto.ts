import { Transform } from 'class-transformer';
import { IsString, Length, ValidateIf } from 'class-validator';

export class ReviewVerificationDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 300)
  reason?: string;
}
