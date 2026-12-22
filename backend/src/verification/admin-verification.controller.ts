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
import { AdminAuthGuard, AdminRequest } from '../admin-auth/admin-auth.guard';
import { RolesGuard } from '../admin-auth/roles.guard';
import { ListVerificationsDto } from './dto/list-verifications.dto';
import { ReviewVerificationDto } from './dto/review-verification.dto';
import { VerificationService } from './verification.service';

@Controller('admin/verifications')
@UseGuards(AdminAuthGuard, RolesGuard)
export class AdminVerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  async list(@Query() query: ListVerificationsDto) {
    return { data: await this.verification.listForAdmin(query.status) };
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AdminRequest,
  ) {
    return { data: await this.verification.approve(id, request.adminUser!.id, request.requestId) };
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  async reject(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewVerificationDto,
    @Req() request: AdminRequest,
  ) {
    return {
      data: await this.verification.reject(
        id,
        request.adminUser!.id,
        dto.reason,
        request.requestId,
      ),
    };
  }
}

