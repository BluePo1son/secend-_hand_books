import { IsInt, Matches, Max, Min, ValidateIf } from 'class-validator';

export class UpdateBookingSettingsDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  bookingDays?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(5)
  @Max(240)
  slotMinutes?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  dayStart?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  dayEnd?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(168)
  pendingTtlHours?: number;
}
