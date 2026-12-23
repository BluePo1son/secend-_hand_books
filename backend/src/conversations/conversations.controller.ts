import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, AuthenticatedRequest } from '../auth/auth.guard';
import { ActiveUserGuard } from '../common/guards/active-user.guard';
import { VerifiedGuard } from '../common/guards/verified.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';
import { ConversationsService } from './conversations.service';
import { ListConversationsDto } from './dto/list-conversations.dto';
import { ListEntriesDto } from './dto/list-entries.dto';
import { MarkReadDto } from './dto/mark-read.dto';
import { SendMessageDto } from './dto/send-message.dto';

@Controller()
@UseGuards(AuthGuard, VerifiedGuard, RateLimitGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post('listings/:id/conversations')
  @HttpCode(HttpStatus.OK)
  @RateLimit('conversationOpen')
  @UseGuards(ActiveUserGuard)
  async openDraft(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return { data: await this.conversations.openDraft(id, request.user) };
  }

  @Get('conversations')
  async list(@Req() request: AuthenticatedRequest, @Query() query: ListConversationsDto) {
    const result = await this.conversations.listForUser(request.user.id, query);
    return {
      data: { items: result.items, nextCursor: result.nextCursor },
      meta: { totalUnread: result.totalUnread },
    };
  }

  @Get('conversations/:id/entries')
  async entries(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Query() query: ListEntriesDto,
  ) {
    const result = await this.conversations.listEntries(id, request.user.id, query);
    return {
      data: {
        items: result.items,
        nextAfterId: result.nextAfterId,
        hasMore: result.hasMore,
      },
      meta: { conversation: result.conversation },
    };
  }

  @Post('conversations/:id/messages')
  @RateLimit('messageSend')
  @UseGuards(ActiveUserGuard)
  async send(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: SendMessageDto,
  ) {
    return { data: await this.conversations.sendText(id, request.user, dto) };
  }

  @Post('conversations/:id/read')
  @HttpCode(HttpStatus.OK)
  @RateLimit('readReport')
  @UseGuards(ActiveUserGuard)
  async read(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: MarkReadDto,
  ) {
    return { data: await this.conversations.markRead(id, request.user.id, dto) };
  }
}
