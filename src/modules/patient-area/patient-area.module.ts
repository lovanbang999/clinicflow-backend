import { Module } from '@nestjs/common';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { AppointmentsModule } from 'src/modules/appointments/appointments.module';
import { BookingsModule } from 'src/modules/bookings/bookings.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { OversightModule } from 'src/modules/oversight/oversight.module';
import { VisitsModule } from 'src/modules/visits/visits.module';
import { MyAccountService } from './my-account.service';
import { MyAppointmentsService } from './my-appointments.service';
import { MyHomeService } from './my-home.service';
import { MyInvoicesService } from './my-invoices.service';
import { MyVisitsService } from './my-visits.service';
import { PatientAreaController } from './patient-area.controller';

@Module({
  imports: [
    AdminSettingsModule,
    AppointmentsModule,
    BookingsModule,
    NotificationsModule,
    OversightModule,
    VisitsModule,
  ],
  controllers: [PatientAreaController],
  providers: [
    MyAccountService,
    MyAppointmentsService,
    MyHomeService,
    MyInvoicesService,
    MyVisitsService,
  ],
  exports: [MyAppointmentsService],
})
export class PatientAreaModule {}
