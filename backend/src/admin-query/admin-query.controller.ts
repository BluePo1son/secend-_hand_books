import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import { Response } from 'express';
import { AdminAuthGuard, AdminRequest } from '../admin-auth/admin-auth.guard';
import { Roles } from '../admin-auth/roles.decorator';
import { RolesGuard } from '../admin-auth/roles.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';
import { AdminQueryService } from './admin-query.service';
import { AuditExportService } from './audit-export.service';
import {
  AdminListingsQueryDto,
  AdminOverviewQueryDto,
  AdminReservationsQueryDto,
  AdminUsersQueryDto,
  AuditExportQueryDto,
} from './dto/admin-query.dto';

@Controller('admin')
@UseGuards(AdminAuthGuard, RolesGuard, RateLimitGuard)
@Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
export class AdminQueryController {
  constructor(
    private readonly query: AdminQueryService,
    private readonly auditExport: AuditExportService,
  ) {}

  @Get('overview')
  @RateLimit('adminRead')
  overview(@Query() query: AdminOverviewQueryDto) {
    return this.query.overview(query);
  }

  @Get('listings')
  @RateLimit('adminRead')
  listings(@Query() query: AdminListingsQueryDto) {
    return this.query.listings(query);
  }

  @Get('listings/:id')
  @RateLimit('adminRead')
  listing(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.query.listingDetail(id);
  }

  @Get('users')
  @RateLimit('adminRead')
  users(@Query() query: AdminUsersQueryDto) {
    return this.query.users(query);
  }

  @Get('users/:id')
  @RateLimit('adminRead')
  user(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.query.userDetail(id);
  }

  @Get('reservations')
  @RateLimit('adminRead')
  reservations(@Query() query: AdminReservationsQueryDto) {
    return this.query.reservations(query);
  }

  @Get('reservations/:id')
  @RateLimit('adminRead')
  reservation(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.query.reservationDetail(id);
  }

  @Get('audit-logs/export')
  @RateLimit('adminAuditExport')
  async exportAuditLogs(
    @Query() query: AuditExportQueryDto,
    @Req() request: AdminRequest,
    @Res() response: Response,
  ): Promise<void> {
    const result = await this.auditExport.export(query, request.adminUser!, request.requestId);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="audit-logs-${result.from}_${result.to}.csv"`,
    );
    response.setHeader('Cache-Control', 'no-store');
    response.send(result.csv);
  }
}
