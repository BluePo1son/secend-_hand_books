import { Transform } from 'class-transformer';
import { IsString, Matches } from 'class-validator';

export class MarkReadDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^\d{1,19}$/)
  lastReadEntryId!: string;
}
