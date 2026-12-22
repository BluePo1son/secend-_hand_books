import { Transform } from 'class-transformer';
import { IsInt, IsISO8601, IsString, Length, Max, Min } from 'class-validator';

export class CreateInviteCodeDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 80)
  batchLabel!: string;

  @IsISO8601({ strict: true })
  expiresAt!: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  maxUses!: number;
}

