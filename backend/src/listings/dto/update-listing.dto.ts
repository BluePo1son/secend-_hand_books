import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { BookCondition, ListingCategory } from '@prisma/client';

export class UpdateListingDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(ListingCategory)
  category?: ListingCategory;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 40)
  title?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(999999)
  originalPriceCents?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(999999)
  priceCents?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(BookCondition)
  conditionLevel?: BookCondition;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(10, 300)
  conditionNote?: string;

  /** 传入时整体替换实拍图列表：1–4 张，第一张作为封面。 */
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @IsString({ each: true })
  imageKeys?: string[];
}
