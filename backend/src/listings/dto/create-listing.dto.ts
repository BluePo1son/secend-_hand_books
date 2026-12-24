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
} from 'class-validator';
import { BookCondition, ListingCategory } from '@prisma/client';

export class CreateListingDto {
  @IsEnum(ListingCategory)
  category!: ListingCategory;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 40)
  title!: string;

  @IsInt()
  @Min(1)
  @Max(999999)
  originalPriceCents!: number;

  @IsInt()
  @Min(1)
  @Max(999999)
  priceCents!: number;

  @IsEnum(BookCondition)
  conditionLevel!: BookCondition;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(10, 300)
  conditionNote!: string;

  /** 卖家实拍图 key（先调用 POST /listings/images 上传），必填 1–4 张，第一张作为封面。 */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @IsString({ each: true })
  imageKeys!: string[];
}
