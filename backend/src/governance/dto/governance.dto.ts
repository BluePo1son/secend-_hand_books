import { Transform, Type } from 'class-transformer';
import {
  IsArray, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID,
  Length, Matches, Max, MaxLength, Min, ValidateIf,
} from 'class-validator';
import { AppealStatus, EnforcementCaseStatus, ReportStatus, ReportTargetType, ReasonCode, ScanStatus } from '@prisma/client';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class CreateReportDto {
  @IsEnum(ReportTargetType)
  targetType!: ReportTargetType;

  @Transform(trim)
  @IsString()
  @MaxLength(64)
  targetId!: string;

  @IsEnum(ReasonCode)
  reasonCode!: ReasonCode;

  @Transform(trim)
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  detail?: string;
}

export class CreateAppealDto {
  @Transform(trim)
  @IsString()
  statement!: string;

  @Transform(trim)
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @IsString({ each: true })
  evidenceRefs?: string[];
}

export class EnforcementFieldsDto {
  @IsOptional()
  @IsUUID()
  reportId?: string;

  @IsEnum(ReasonCode)
  reasonCode!: ReasonCode;

  @Transform(trim)
  @IsString()
  reasonDetail!: string;

  @Transform(trim)
  @IsString()
  ruleBasis!: string;

  @Transform(({ value }) => Array.isArray(value) ? value.map((item) => typeof item === 'string' ? item.trim() : item) : value)
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @IsString({ each: true })
  evidenceRefs?: string[];
}

export class EmptyDto {}

export class ResolveReportDto {
  @IsIn(['RESOLVED', 'DISMISSED'])
  status!: 'RESOLVED' | 'DISMISSED';

  @Transform(trim)
  @IsString()
  resolutionNote!: string;
}

export class DecideAppealDto {
  @IsIn(['ACCEPTED', 'REJECTED'])
  decision!: 'ACCEPTED' | 'REJECTED';

  @Transform(trim)
  @IsString()
  decisionNote!: string;

  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(['ON_SALE', 'FORCE_DELISTED'])
  restorationStatus?: 'ON_SALE' | 'FORCE_DELISTED';
}

export class CursorQueryDto {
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

export class AdminReportQueryDto extends CursorQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(ScanStatus)
  scanStatus?: ScanStatus;
}

export class AdminAppealQueryDto extends CursorQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(AppealStatus)
  status?: AppealStatus;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(ScanStatus)
  scanStatus?: ScanStatus;
}

export class AdminCaseQueryDto extends CursorQueryDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(EnforcementCaseStatus)
  status?: EnforcementCaseStatus;
}

export class AuditQueryDto extends CursorQueryDto {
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
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from 日期格式必须为 YYYY-MM-DD' })
  from?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to 日期格式必须为 YYYY-MM-DD' })
  to?: string;
}

export { Matches, IsUUID };
