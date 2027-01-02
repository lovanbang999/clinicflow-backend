import { Module } from '@nestjs/common';
import { BookingsModule } from 'src/modules/bookings/bookings.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { SchedulesModule } from 'src/modules/schedules/schedules.module';
import { VisitsModule } from 'src/modules/visits/visits.module';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';
import { CallsController } from './calls.controller';
import { CallsService } from './calls.service';
import { LeavesController } from './leaves.controller';
import { LeavesService } from './leaves.service';
import { RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';

@Module({
  imports: [BookingsModule, NotificationsModule, SchedulesModule, VisitsModule],
  controllers: [
    CalendarController,
    CallsController,
    LeavesController,
    RequestsController,
  ],
  providers: [CalendarService, CallsService, LeavesService, RequestsService],
  exports: [CalendarService],
})
export class AppointmentsModule {}
