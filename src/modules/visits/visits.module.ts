import { Module } from '@nestjs/common';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { QueueModule } from 'src/modules/queue/queue.module';
import { BoardsController } from './boards.controller';
import { BoardsService } from './boards.service';
import { OrderWorkController } from './order-work.controller';
import { OrderWorkService } from './order-work.service';
import { AllergiesController } from './allergies.controller';
import { RecordDocumentsController } from './record-documents.controller';
import { RecordDocumentsService } from './record-documents.service';
import { VisitNoticesService } from './visit-notices.service';
import { VisitsController } from './visits.controller';
import { VisitsService } from './visits.service';

@Module({
  imports: [AdminSettingsModule, NotificationsModule, QueueModule],
  controllers: [
    VisitsController,
    AllergiesController,
    BoardsController,
    OrderWorkController,
    RecordDocumentsController,
  ],
  providers: [
    VisitsService,
    VisitNoticesService,
    BoardsService,
    OrderWorkService,
    RecordDocumentsService,
  ],
  exports: [VisitNoticesService, VisitsService],
})
export class VisitsModule {}
