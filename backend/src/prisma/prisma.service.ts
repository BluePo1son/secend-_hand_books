import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const log: Prisma.PrismaClientOptions['log'] =
      process.env.PRISMA_LOG_QUERIES === 'true'
        ? [{ emit: 'event', level: 'query' }, 'warn', 'error']
        : process.env.NODE_ENV === 'development'
          ? ['warn', 'error']
          : ['error'];
    super({ log });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
