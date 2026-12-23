import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min, ValidateIf,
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
  @MaxLength(1000)
  detail?: string;
}

export class CreateAppealDto {
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  statement!: string;

  @Transform(trim)
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  evidenceRefs?: string[];
}

export class EnforcementFieldsDto {
  @IsEnum(ReasonCode)
  reasonCode!: ReasonCode;

  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  reasonDetail!: string;

  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  ruleBasis!: string;

  @Transform(({ value }) => Array.isArray(value) ? value.map((item) => typeof item === 'string' ? item.trim() : item) : value)
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  evidenceRefs?: string[];
}

export class EmptyDto {}

export class ResolveReportDto {
  @IsIn(['RESOLVED', 'DISMISSED'])
  status!: 'RESOLVED' | 'DISMISSED';

  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  resolutionNote!: string;
}

export class DecideAppealDto {
  @IsIn(['ACCEPTED', 'REJECTED'])
  decision!: 'ACCEPTED' | 'REJECTED';

  @Transform(trim)
  @IsString()
  @MaxLength(1000)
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
}

export { Matches, IsUUID };
