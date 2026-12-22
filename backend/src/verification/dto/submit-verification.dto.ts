import { Transform } from 'class-transformer';
import { IsString, Length, ValidateIf } from 'class-validator';

export class SubmitVerificationDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(5, 500)
  statement?: string;
}
