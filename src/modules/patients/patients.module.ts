import { Module } from '@nestjs/common';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { FamilyDeskService } from './family-desk.service';
import { PatientsDeskController } from './patients-desk.controller';
import { PatientsDeskService } from './patients-desk.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PatientsDeskController],
  providers: [PatientsDeskService, FamilyDeskService],
})
export class PatientsModule {}
