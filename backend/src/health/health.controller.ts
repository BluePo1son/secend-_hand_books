import { Controller, Get, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  live(): { status: 'ok'; service: 'shuxiang-api'; database: 'not_checked' } {
    return { status: 'ok', service: 'shuxiang-api', database: 'not_checked' };
  }

  async ready(): Promise<{ status: 'ok'; service: 'shuxiang-api'; database: 'up' }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', service: 'shuxiang-api', database: 'up' };
    } catch {
      throw new ServiceUnavailableException({
        code: 'DATABASE_UNAVAILABLE',
        message: '数据库暂不可用',
      });
    }
  }
}

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  live(): { data: ReturnType<HealthService['live']> } {
    return { data: this.health.live() };
  }

  @Get('ready')
  async ready(): Promise<{ data: Awaited<ReturnType<HealthService['ready']>> }> {
    return { data: await this.health.ready() };
  }
}

