import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { BookCondition, ListingCategory } from '@prisma/client';

export class UpdateListingDto {
  @IsOptional()
  @IsEnum(ListingCategory)
  category?: ListingCategory;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 40)
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 30)
  author?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999999)
  originalPriceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999999)
  priceCents?: number;

  @IsOptional()
  @IsEnum(BookCondition)
  conditionLevel?: BookCondition;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(10, 300)
  conditionNote?: string;
}

