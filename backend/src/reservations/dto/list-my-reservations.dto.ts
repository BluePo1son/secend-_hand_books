import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class ListMyReservationsDto {
  @IsIn(['buyer', 'seller'])
  role!: 'buyer' | 'seller';

  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  cursor?: string;

  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
