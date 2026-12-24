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
import { AdminAuthGuard, AdminRequest } from '../admin-auth/admin-auth.guard';
import { RolesGuard } from '../admin-auth/roles.guard';
import { AuthGuard } from '../auth/auth.guard';
import { VerifiedGuard } from '../common/guards/verified.guard';
import { CatalogConfigService } from './catalog-config.service';
import { CreateLocationDto } from './dto/create-location.dto';
import { ListLocationsDto } from './dto/list-locations.dto';
import { UpdateBookingSettingsDto } from './dto/update-booking-settings.dto';
import { UpdateLocationDto } from './dto/update-location.dto';

@Controller()
@UseGuards(AuthGuard, VerifiedGuard)
export class StudentConfigController {
  constructor(private readonly config: CatalogConfigService) {}

  @Get('locations')
  async locations() {
    return { data: await this.config.listLocations(true) };
  }

  @Get('config/booking')
  async booking() {
    return { data: await this.config.getBookingAvailability() };
  }
}

@Controller('admin/locations')
@UseGuards(AdminAuthGuard, RolesGuard)
export class AdminLocationsController {
  constructor(private readonly config: CatalogConfigService) {}

  @Get()
  async list(@Query() query: ListLocationsDto) {
    const result = await this.config.listLocations(false, query);
    return {
      data: { items: result.items, nextCursor: result.nextCursor ?? null },
      meta: { total: result.total ?? result.items.length },
    };
  }

  @Post()
  async create(@Body() dto: CreateLocationDto, @Req() request: AdminRequest) {
    return { data: await this.config.createLocation(dto, request.adminUser!.id, request.requestId) };
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateLocationDto,
    @Req() request: AdminRequest,
  ) {
    return {
      data: await this.config.updateLocation(id, dto, request.adminUser!.id, request.requestId),
    };
  }
}

@Controller('admin/settings')
@UseGuards(AdminAuthGuard, RolesGuard)
export class AdminSettingsController {
  constructor(private readonly config: CatalogConfigService) {}

  @Get('booking')
  async getBooking() {
    return { data: await this.config.getBookingSettings() };
  }

  @Patch('booking')
  @HttpCode(HttpStatus.OK)
  async updateBooking(@Body() dto: UpdateBookingSettingsDto, @Req() request: AdminRequest) {
    return {
      data: await this.config.updateBookingSettings(dto, request.adminUser!.id, request.requestId),
    };
  }
}
