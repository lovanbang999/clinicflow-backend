import { Module } from '@nestjs/common';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { DiseasesService } from './diseases.service';
import { IncidentsService } from './incidents.service';
import { SafetyController } from './safety.controller';
import { SafetyService } from './safety.service';

@Module({
  imports: [NotificationsModule],
  controllers: [SafetyController],
  providers: [SafetyService, IncidentsService, DiseasesService],
})
export class SafetyModule {}
