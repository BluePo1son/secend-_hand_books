import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class RedeemInviteCodeDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 128)
  code!: string;
}

