import { Transform } from 'class-transformer';
import { IsISO8601, IsString, IsUUID, ValidateIf } from 'class-validator';

export class CreateReservationDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsISO8601({ strict: true })
  slotStart!: string;

  @IsUUID('4')
  locationId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  note?: string;
}
