import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AdminRole } from '@prisma/client';
import { AdminAuthGuard, AdminRequest } from '../admin-auth/admin-auth.guard';
import { Roles } from '../admin-auth/roles.decorator';
import { RolesGuard } from '../admin-auth/roles.guard';
import { CreateInviteCodeDto } from './dto/create-invite-code.dto';
import { ListInviteCodesDto } from './dto/list-invite-codes.dto';
import { UpdateInviteCodeDto } from './dto/update-invite-code.dto';
import { InviteCodesService } from './invite-codes.service';

@Controller('admin/invite-codes')
@UseGuards(AdminAuthGuard, RolesGuard)
@Roles(AdminRole.SUPER_ADMIN)
export class AdminInviteController {
  constructor(private readonly inviteCodes: InviteCodesService) {}

  @Post()
  async create(@Body() dto: CreateInviteCodeDto, @Req() request: AdminRequest) {
    return {
      data: await this.inviteCodes.create(dto, request.adminUser!.id, request.requestId),
    };
  }

  @Get()
  async list(@Query() query: ListInviteCodesDto) {
    const result = await this.inviteCodes.list(query);
    return {
      data: { items: result.items, nextCursor: result.nextCursor },
      meta: { total: result.total },
    };
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateInviteCodeDto,
    @Req() request: AdminRequest,
  ) {
    return {
      data: await this.inviteCodes.setEnabled(id, dto.enabled, request.adminUser!.id, request.requestId),
    };
  }
}

