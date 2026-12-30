import { Module } from '@nestjs/common';
import { ManagementController } from './management.controller';
import { OverviewService } from './overview.service';
import { ReportsService } from './reports.service';

@Module({
  controllers: [ManagementController],
  providers: [OverviewService, ReportsService],
})
export class ManagementModule {}
