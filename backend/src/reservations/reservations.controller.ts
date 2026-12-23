import {
  Body,
  Controller,
  Get,
  Headers,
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
import { CreateReservationDto } from './dto/create-reservation.dto';
import { EmptyActionDto } from './dto/empty-action.dto';
import { ListMyReservationsDto } from './dto/list-my-reservations.dto';
import { ReservationReasonDto } from './dto/reservation-reason.dto';
import { ReservationsService } from './reservations.service';

@Controller()
@UseGuards(AuthGuard, VerifiedGuard, RateLimitGuard)
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Post('listings/:id/reservations')
  @RateLimit('reservationWrite')
  @UseGuards(ActiveUserGuard)
  async create(
    @Param('id', new ParseUUIDPipe({ version: '4' })) listingId: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateReservationDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.reservations.create(listingId, request.user, dto, idempotencyKey);
  }

  @Get('me/reservations')
  async mine(@Req() request: AuthenticatedRequest, @Query() query: ListMyReservationsDto) {
    const result = await this.reservations.listMine(request.user.id, query);
    return {
      data: { items: result.items, nextCursor: result.nextCursor },
      meta: { role: query.role, pendingCount: result.pendingCount },
    };
  }

  @Get('reservations/:id')
  async detail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.reservations.getDetail(id, request.user.id);
  }

  @Post('reservations/:id/accept')
  @HttpCode(HttpStatus.OK)
  @RateLimit('reservationWrite')
  @UseGuards(ActiveUserGuard)
  async accept(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() _body?: EmptyActionDto,
  ) {
    return this.reservations.accept(id, request.user);
  }

  @Post('reservations/:id/reject')
  @HttpCode(HttpStatus.OK)
  @RateLimit('reservationWrite')
  @UseGuards(ActiveUserGuard)
  async reject(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto?: ReservationReasonDto,
  ) {
    return this.reservations.reject(id, request.user, dto?.reason);
  }

  @Post('reservations/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RateLimit('reservationWrite')
  @UseGuards(ActiveUserGuard)
  async cancel(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto?: ReservationReasonDto,
  ) {
    return this.reservations.cancel(id, request.user, dto?.reason);
  }

  @Post('reservations/:id/complete')
  @HttpCode(HttpStatus.OK)
  @RateLimit('reservationWrite')
  @UseGuards(ActiveUserGuard)
  async complete(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() _body?: EmptyActionDto,
  ) {
    return this.reservations.complete(id, request.user);
  }
}
