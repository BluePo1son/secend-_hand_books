import { Transform } from 'class-transformer';
import { IsString, ValidateIf } from 'class-validator';

export class ReservationReasonDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  reason?: string;
}
