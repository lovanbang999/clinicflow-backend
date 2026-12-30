import { Module } from '@nestjs/common';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { QueueModule } from 'src/modules/queue/queue.module';
import { AllergiesController } from './allergies.controller';
import { VisitNoticesService } from './visit-notices.service';
import { VisitsController } from './visits.controller';
import { VisitsService } from './visits.service';

@Module({
  imports: [AdminSettingsModule, NotificationsModule, QueueModule],
  controllers: [VisitsController, AllergiesController],
  providers: [VisitsService, VisitNoticesService],
  exports: [VisitNoticesService],
})
export class VisitsModule {}
