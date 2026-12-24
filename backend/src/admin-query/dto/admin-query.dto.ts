import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CampusVerificationStatus,
  ListingCategory,
  ListingStatus,
  ReservationStatus,
  UserStatus,
} from '@prisma/client';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export class PaginationQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  cursor?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class DateRangeQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from 日期格式必须为 YYYY-MM-DD' })
  from?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to 日期格式必须为 YYYY-MM-DD' })
  to?: string;
}

export class AdminOverviewQueryDto extends DateRangeQueryDto {}

export class AdminListingsQueryDto extends PaginationQueryDto {
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(1, 40)
  q?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(ListingStatus)
  status?: ListingStatus;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(ListingCategory)
  category?: ListingCategory;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsUUID('4')
  sellerId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from 日期格式必须为 YYYY-MM-DD' })
  from?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to 日期格式必须为 YYYY-MM-DD' })
  to?: string;
}

export class AdminUsersQueryDto extends PaginationQueryDto {
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(1, 40)
  q?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsUUID('4')
  id?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(CampusVerificationStatus)
  verification?: CampusVerificationStatus;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from 日期格式必须为 YYYY-MM-DD' })
  from?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to 日期格式必须为 YYYY-MM-DD' })
  to?: string;
}

export class AdminReservationsQueryDto extends PaginationQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(ReservationStatus)
  status?: ReservationStatus;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsUUID('4')
  listingId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsUUID('4')
  buyerId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsUUID('4')
  sellerId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from 日期格式必须为 YYYY-MM-DD' })
  from?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to 日期格式必须为 YYYY-MM-DD' })
  to?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'slotDate 日期格式必须为 YYYY-MM-DD' })
  slotDate?: string;
}

export class AuditExportQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetType?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(['ADMIN', 'USER', 'SYSTEM'])
  actorType?: 'ADMIN' | 'USER' | 'SYSTEM';

  @Transform(blankToUndefined)
  @IsOptional()
  @IsUUID('4')
  actorId?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(1, 64)
  action?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(1, 40)
  keyword?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from 日期格式必须为 YYYY-MM-DD' })
  from?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to 日期格式必须为 YYYY-MM-DD' })
  to?: string;
}
