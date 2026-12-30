import { Module } from '@nestjs/common';
import { PatientsDeskController } from './patients-desk.controller';
import { PatientsDeskService } from './patients-desk.service';

@Module({
  controllers: [PatientsDeskController],
  providers: [PatientsDeskService],
})
export class PatientsModule {}
