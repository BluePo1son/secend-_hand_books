import { Module } from '@nestjs/common';
import { CatalogConfigModule } from '../catalog-config/catalog-config.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { ReservationSchedulerService } from './reservation-scheduler.service';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [CatalogConfigModule, ConversationsModule],
  controllers: [ReservationsController],
  providers: [ReservationsService, ReservationSchedulerService],
  exports: [ReservationsService],
})
export class ReservationsModule {}
