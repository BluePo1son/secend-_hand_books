import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Length } from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class StudentVerifyDto {
  @Transform(trimString)
  @IsString()
  @Length(1, 64)
  studentId!: string;
}

export class RegisterAccountDto {
  @IsString()
  @IsNotEmpty()
  @Length(8, 4096)
  verificationTicket!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value : value))
  @IsString()
  @Length(1, 128)
  password!: string;

  @IsString()
  @Length(1, 128)
  confirmPassword!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(0, 24)
  nickname?: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  avatarKey?: string;

  @IsOptional()
  agreeTerms?: boolean;
}

export class PasswordLoginDto {
  @Transform(trimString)
  @IsString()
  @Length(1, 64)
  studentId!: string;

  @IsString()
  @Length(1, 128)
  password!: string;
}

export class UpdateMeDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 24)
  nickname?: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  avatarKey?: string;
}

export class ChangePasswordDto {
  @IsString()
  @Length(1, 128)
  currentPassword!: string;

  @IsString()
  @Length(1, 128)
  newPassword!: string;

  @IsString()
  @Length(1, 128)
  confirmPassword!: string;
}
