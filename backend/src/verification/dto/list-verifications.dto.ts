import { Transform, Type } from 'class-transformer';
import { CampusVerificationStatus } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const blankToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class ListVerificationsDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsEnum(CampusVerificationStatus)
  status?: CampusVerificationStatus;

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

