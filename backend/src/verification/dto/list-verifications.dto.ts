import { CampusVerificationStatus } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';

export class ListVerificationsDto {
  @IsOptional()
  @IsEnum(CampusVerificationStatus)
  status?: CampusVerificationStatus;
}

