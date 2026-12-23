import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ReservationsService } from './reservations.service';

@Injectable()
export class ReservationSchedulerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReservationSchedulerService.name);
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(private readonly reservations: ReservationsService) {}

  onApplicationBootstrap(): void {
    // Tests invoke the task methods directly; never create background timers in e2e runs.
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    const expiryTimer = setInterval(() => {
      void this.reservations.runExpiryOnce().catch((error: unknown) => {
        this.logger.error(
          `Reservation expiry scheduler failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, 60_000);
    expiryTimer.unref();
    this.timers.push(expiryTimer);
    const cleanupTimer = setInterval(() => {
      void this.reservations.runIdempotencyCleanupOnce().catch((error: unknown) => {
        this.logger.error(
          `Idempotency cleanup scheduler failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, 24 * 60 * 60 * 1000);
    cleanupTimer.unref();
    this.timers.push(cleanupTimer);
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers.length = 0;
  }
}
