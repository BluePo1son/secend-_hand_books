import {
  Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import { AdminAuthGuard, AdminRequest } from '../admin-auth/admin-auth.guard';
import { Roles } from '../admin-auth/roles.decorator';
import { RolesGuard } from '../admin-auth/roles.guard';
import { AuthGuard, AuthenticatedRequest } from '../auth/auth.guard';
import { ActiveUserGuard } from '../common/guards/active-user.guard';
import { VerifiedGuard } from '../common/guards/verified.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';
import {
  AdminAppealQueryDto, AdminCaseQueryDto, AdminReportQueryDto, AuditQueryDto,
  CreateAppealDto, CreateReportDto, CursorQueryDto, DecideAppealDto,
  EmptyDto, EnforcementFieldsDto, ResolveReportDto,
} from './dto/governance.dto';
import { GovernanceService } from './governance.service';

@Controller()
@UseGuards(AuthGuard, VerifiedGuard, RateLimitGuard)
export class GovernanceStudentController {
  constructor(private readonly governance: GovernanceService) {}

  @Post('reports')
  @RateLimit('reportCreate')
  @UseGuards(ActiveUserGuard)
  createReport(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateReportDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.governance.createReport(request.user, dto, key, (request as unknown as { requestId?: string }).requestId);
  }

  @Get('me/reports')
  myReports(@Req() request: AuthenticatedRequest, @Query() query: CursorQueryDto) {
    return this.governance.myReports(request.user.id, query);
  }

  @Get('me/enforcement-cases')
  myCases(@Req() request: AuthenticatedRequest, @Query() query: AdminCaseQueryDto) {
    return this.governance.myCases(request.user.id, query);
  }

  @Get('me/enforcement-cases/:id')
  myCase(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Req() request: AuthenticatedRequest) {
    return this.governance.myCaseDetail(id, request.user.id);
  }

  @Post('enforcement-cases/:id/appeals')
  @RateLimit('appealCreate')
  createAppeal(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateAppealDto,
  ) {
    return this.governance.createAppeal(id, request.user, dto, (request as unknown as { requestId?: string }).requestId);
  }

  @Get('me/appeals')
  myAppeals(@Req() request: AuthenticatedRequest, @Query() query: CursorQueryDto) {
    return this.governance.myAppeals(request.user.id, query);
  }
}

@Controller('admin')
@UseGuards(AdminAuthGuard, RolesGuard, RateLimitGuard)
export class GovernanceAdminController {
  constructor(private readonly governance: GovernanceService) {}

  @Post('listings/:id/force-delist')
  @Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
  @RateLimit('adminGovernanceWrite')
  forceDelist(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
    @Body() dto: EnforcementFieldsDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.governance.enforceListing(id, 'FORCE_DELIST', request.adminUser!, dto, key, request.requestId);
  }

  @Post('listings/:id/permanently-remove')
  @Roles(AdminRole.SUPER_ADMIN)
  @RateLimit('adminGovernanceWrite')
  permanentlyRemove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
    @Body() dto: EnforcementFieldsDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.governance.enforceListing(id, 'PERMANENT_REMOVE', request.adminUser!, dto, key, request.requestId);
  }

  @Post('users/:id/ban')
  @Roles(AdminRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.OK)
  @RateLimit('adminGovernanceWrite')
  ban(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
    @Body() dto: EnforcementFieldsDto,
  ) {
    return this.governance.banUser(id, request.adminUser!, dto, request.requestId);
  }

  @Post('users/:id/unban')
  @Roles(AdminRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.OK)
  @RateLimit('adminGovernanceWrite')
  unban(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
    @Body() _dto: EmptyDto,
  ) {
    return this.governance.unbanUser(id, request.adminUser!, request.requestId);
  }

  @Get('reports')
  @Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
  reports(@Query() query: AdminReportQueryDto) {
    return this.governance.adminReports(query);
  }

  @Post('reports/:id/resolve')
  @Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.OK)
  @RateLimit('adminGovernanceWrite')
  resolveReport(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
    @Body() dto: ResolveReportDto,
  ) {
    return this.governance.resolveReport(id, request.adminUser!, dto, request.requestId);
  }

  @Get('appeals')
  @Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
  appeals(@Query() query: AdminAppealQueryDto) {
    return this.governance.adminAppeals(query);
  }

  @Post('appeals/:id/decide')
  @Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.OK)
  @RateLimit('adminGovernanceWrite')
  decideAppeal(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
    @Body() dto: DecideAppealDto,
  ) {
    return this.governance.decideAppeal(id, request.adminUser!, dto, request.requestId);
  }

  @Get('audit-logs')
  @Roles(AdminRole.OPERATOR, AdminRole.SUPER_ADMIN)
  auditLogs(@Query() query: AuditQueryDto) {
    return this.governance.auditLogs(query);
  }
}
