import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

export class UpdateBookingSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  bookingDays?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  slotMinutes?: number;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  dayStart?: string;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  dayEnd?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(168)
  pendingTtlHours?: number;
}

