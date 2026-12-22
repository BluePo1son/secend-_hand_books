import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class AdminLoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 80)
  username!: string;

  @IsString()
  @Length(1, 200)
  password!: string;
}

