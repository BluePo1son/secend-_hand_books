import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard, AuthenticatedRequest } from '../auth/auth.guard';
import { ActiveUserGuard } from '../common/guards/active-user.guard';
import { VerifiedGuard } from '../common/guards/verified.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';
import { CreateListingDto } from './dto/create-listing.dto';
import { ListListingsDto, MyListingsQueryDto } from './dto/list-listings.dto';
import { SearchListingsDto } from './dto/search-listings.dto';
import { UpdateListingDto } from './dto/update-listing.dto';
import {
  ListingImagesService,
  MAX_LISTING_IMAGE_BYTES,
  type UploadedImageFile,
} from './listing-images.service';
import { ListingsService } from './listings.service';

@Controller()
@UseGuards(AuthGuard, VerifiedGuard)
export class ListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly listingImages: ListingImagesService,
  ) {}

  private applyUpdate(id: string, request: AuthenticatedRequest, dto: UpdateListingDto) {
    return this.listings.update(id, request.user, dto);
  }

  /** 上传单张卖家实拍图（multipart 字段名 file），返回 imageKey 供发布/编辑书目使用。 */
  @Post('listings/images')
  @UseGuards(ActiveUserGuard, RateLimitGuard)
  @RateLimit('listingImageUpload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_LISTING_IMAGE_BYTES, files: 1 },
    }),
  )
  async uploadImage(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file?: UploadedImageFile,
  ) {
    return { data: this.listingImages.saveListingImage(request.user.id, file) };
  }

  @Get('listings')
  async listPublic(@Query() query: ListListingsDto) {
    return { data: await this.listings.listPublic(query) };
  }

  @Get('search')
  async search(@Query() query: SearchListingsDto) {
    return { data: await this.listings.search(query) };
  }

  @Get('listings/:id')
  async detail(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.listings.getDetail(id);
  }

  @Get('me/listings')
  async mine(@Req() request: AuthenticatedRequest, @Query() query: MyListingsQueryDto) {
    return { data: await this.listings.listMine(request.user.id, query) };
  }

  @Post('listings')
  @UseGuards(ActiveUserGuard)
  async create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateListingDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.listings.create(request.user, dto, idempotencyKey);
  }

  @Patch('listings/:id')
  @UseGuards(ActiveUserGuard)
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateListingDto,
  ) {
    return this.applyUpdate(id, request, dto);
  }

  @Put('listings/:id')
  @UseGuards(ActiveUserGuard)
  async updateWithPut(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateListingDto,
  ) {
    return this.applyUpdate(id, request, dto);
  }

  @Post('listings/:id/delist')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ActiveUserGuard)
  async delist(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.listings.delist(id, request.user);
  }

  @Post('listings/:id/relist')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ActiveUserGuard)
  async relist(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.listings.relist(id, request.user);
  }
}
