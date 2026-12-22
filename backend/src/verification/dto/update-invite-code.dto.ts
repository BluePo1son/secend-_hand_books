import { IsBoolean } from 'class-validator';

export class UpdateInviteCodeDto {
  @IsBoolean()
  enabled!: boolean;
}

