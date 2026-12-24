import { Module } from '@nestjs/common';
import { AdminQueryController } from './admin-query.controller';
import { AdminQueryService } from './admin-query.service';
import { AuditExportService } from './audit-export.service';

@Module({
  controllers: [AdminQueryController],
  providers: [AdminQueryService, AuditExportService],
})
export class AdminQueryModule {}
