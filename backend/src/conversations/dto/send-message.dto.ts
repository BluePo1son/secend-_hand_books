import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';

export class SendMessageDto {
  @IsString()
  body!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  clientMessageId!: string;
}
