import { Module } from '@nestjs/common';
import { GovernanceAdminController, GovernanceStudentController } from './governance.controller';
import { GovernanceScanService, GovernanceSchedulerService } from './governance-scan.service';
import { GovernanceService } from './governance.service';

@Module({
  controllers: [GovernanceStudentController, GovernanceAdminController],
  providers: [GovernanceService, GovernanceScanService, GovernanceSchedulerService],
  exports: [GovernanceService, GovernanceScanService],
})
export class GovernanceModule {}
