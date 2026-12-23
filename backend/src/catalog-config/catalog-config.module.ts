import { Module } from '@nestjs/common';
import { CatalogConfigService } from './catalog-config.service';
import {
  AdminLocationsController,
  AdminSettingsController,
  StudentConfigController,
} from './catalog-config.controller';

@Module({
  controllers: [StudentConfigController, AdminLocationsController, AdminSettingsController],
  providers: [CatalogConfigService],
  exports: [CatalogConfigService],
})
export class CatalogConfigModule {}
