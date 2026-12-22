import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ListingCategory } from '@prisma/client';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class ListListingsDto {
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsEnum(ListingCategory)
  category?: ListingCategory;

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

export class MyListingsQueryDto {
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

