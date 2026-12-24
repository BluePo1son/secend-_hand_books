import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { decodeLocationCursor, encodeLocationCursor } from '../admin-query/admin-query.util';
import {
  BUSINESS_TIMEZONE,
  generateBookingSlots,
  type BookableSlot,
} from '../reservations/booking-time';
import { CreateLocationDto } from './dto/create-location.dto';
import { ListLocationsDto } from './dto/list-locations.dto';
import { UpdateBookingSettingsDto } from './dto/update-booking-settings.dto';
import { UpdateLocationDto } from './dto/update-location.dto';

export interface BookingSettings {
  bookingDays: number;
  slotMinutes: number;
  dayStart: string;
  dayEnd: string;
  pendingTtlHours: number;
}

export const DEFAULT_BOOKING_SETTINGS: BookingSettings = {
  bookingDays: 7,
  slotMinutes: 30,
  dayStart: '08:00',
  dayEnd: '22:00',
  pendingTtlHours: 24,
};

const BOOKING_SETTING_KEY = 'booking';

function minutesOfDay(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

@Injectable()
export class CatalogConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private validateBooking(settings: BookingSettings): void {
    const start = minutesOfDay(settings.dayStart);
    const end = minutesOfDay(settings.dayEnd);
    if (start >= end || end - start < settings.slotMinutes) {
      throw new UnprocessableEntityException({
        code: 'INVALID_BOOKING_SETTINGS',
        message: '预约时间窗口必须至少容纳一个完整时段',
      });
    }
  }

  async getBookingSettingsWith(
    client: Pick<Prisma.TransactionClient, 'systemSetting'>,
  ): Promise<BookingSettings> {
    const row = await client.systemSetting.findUnique({ where: { key: BOOKING_SETTING_KEY } });
    if (!row) {
      return { ...DEFAULT_BOOKING_SETTINGS };
    }
    return row.value as unknown as BookingSettings;
  }

  async getBookingSettings(): Promise<BookingSettings> {
    return this.getBookingSettingsWith(this.prisma);
  }

  async getBookingAvailability(nowOverride?: Date): Promise<
    BookingSettings & {
      timezone: string;
      generatedAt: string;
      slots: BookableSlot[];
    }
  > {
    const [settings, rows] = await Promise.all([
      this.getBookingSettings(),
      nowOverride
        ? Promise.resolve([{ now: nowOverride }])
        : this.prisma.$queryRaw<Array<{ now: Date }>>`
            SELECT date_trunc('milliseconds', clock_timestamp()) AS now
          `,
    ]);
    const now = rows[0].now;
    return {
      ...settings,
      timezone: BUSINESS_TIMEZONE,
      generatedAt: now.toISOString(),
      slots: generateBookingSlots(settings, now, BUSINESS_TIMEZONE),
    };
  }

  async updateBookingSettings(
    dto: UpdateBookingSettingsDto,
    adminId: string,
    requestId?: string,
  ): Promise<BookingSettings> {
    const patch = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    ) as Partial<BookingSettings>;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('system_settings:booking'))`;
      const existing = await tx.systemSetting.findUnique({ where: { key: BOOKING_SETTING_KEY } });
      const current = existing
        ? (existing.value as unknown as BookingSettings)
        : { ...DEFAULT_BOOKING_SETTINGS };
      const next: BookingSettings = { ...current, ...patch };
      this.validateBooking(next);
      await tx.systemSetting.upsert({
        where: { key: BOOKING_SETTING_KEY },
        create: {
          key: BOOKING_SETTING_KEY,
          value: next as unknown as Prisma.InputJsonValue,
          updatedByAdminId: adminId,
        },
        update: {
          value: next as unknown as Prisma.InputJsonValue,
          updatedByAdminId: adminId,
        },
      });
      await this.audit.record(
        {
          actorType: 'ADMIN',
          actorId: adminId,
          action: 'BOOKING_SETTINGS_UPDATED',
          targetType: 'SYSTEM_SETTING',
          targetId: BOOKING_SETTING_KEY,
          metadata: next as unknown as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
      return next;
    });
  }

  private locationView(location: { id: string; name: string; enabled: boolean; sortOrder: number }) {
    return {
      id: location.id,
      name: location.name,
      enabled: location.enabled,
      sortOrder: location.sortOrder,
    };
  }

  async listLocations(enabledOnly: boolean, query?: ListLocationsDto) {
    const where: Prisma.LocationWhereInput | undefined = enabledOnly ? { enabled: true } : undefined;
    const orderBy: Prisma.LocationOrderByWithRelationInput[] = [
      { sortOrder: 'asc' },
      { name: 'asc' },
      { id: 'asc' },
    ];
    if (!query) {
      const rows = await this.prisma.location.findMany({ where, orderBy, take: 200 });
      return { items: rows.map((row) => this.locationView(row)) };
    }
    const limit = query.limit ?? 20;
    const cursor = decodeLocationCursor(query.cursor);
    const pageWhere: Prisma.LocationWhereInput | undefined = cursor
      ? {
          AND: [
            where ?? {},
            {
              OR: [
                { sortOrder: { gt: cursor.sortOrder } },
                { sortOrder: cursor.sortOrder, name: { gt: cursor.name } },
                { sortOrder: cursor.sortOrder, name: cursor.name, id: { gt: cursor.id } },
              ],
            },
          ],
        }
      : where;
    const [rows, total] = await Promise.all([
      this.prisma.location.findMany({ where: pageWhere, orderBy, take: limit + 1 }),
      this.prisma.location.count({ where }),
    ]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.locationView(row)),
      nextCursor:
        hasMore && last
          ? encodeLocationCursor({ sortOrder: last.sortOrder, name: last.name, id: last.id })
          : null,
      total,
    };
  }

  async createLocation(dto: CreateLocationDto, adminId: string, requestId?: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.location.create({
          data: {
            name: dto.name,
            enabled: dto.enabled ?? true,
            sortOrder: dto.sortOrder ?? 0,
          },
        });
        await this.audit.record(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            action: 'LOCATION_CREATED',
            targetType: 'LOCATION',
            targetId: created.id,
            metadata: { name: created.name },
            requestId,
          },
          tx,
        );
        return this.locationView(created);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: 'LOCATION_NAME_TAKEN', message: '预约地点名称已存在' });
      }
      throw error;
    }
  }

  async updateLocation(id: string, dto: UpdateLocationDto, adminId: string, requestId?: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.location.findUnique({ where: { id } });
        if (!existing) {
          throw new NotFoundException({ code: 'LOCATION_NOT_FOUND', message: '预约地点不存在' });
        }
        const updated = await tx.location.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          },
        });
        await this.audit.record(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            action: 'LOCATION_UPDATED',
            targetType: 'LOCATION',
            targetId: id,
            metadata: { name: updated.name, enabled: updated.enabled, sortOrder: updated.sortOrder },
            requestId,
          },
          tx,
        );
        return this.locationView(updated);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: 'LOCATION_NAME_TAKEN', message: '预约地点名称已存在' });
      }
      throw error;
    }
  }
}
