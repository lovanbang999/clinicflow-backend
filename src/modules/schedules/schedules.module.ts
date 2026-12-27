import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/core/database/database.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { SchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';
import { OffDaysService } from './services/off-days.service';
import { SlotsService } from './services/slots.service';

@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [SchedulesController],
  providers: [SchedulesService, OffDaysService, SlotsService],
  exports: [SchedulesService, OffDaysService, SlotsService],
})
export class SchedulesModule {}
