import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { PatientAreaModule } from 'src/modules/patient-area/patient-area.module';
import { SchedulesModule } from 'src/modules/schedules/schedules.module';
import { ServicesModule } from 'src/modules/services/services.module';
import { AiController } from './ai.controller';
import { AiSessionService } from './ai-session.service';
import { AssistantProviders } from './assistant-providers';
import { AssistantTools } from './assistant-tools.service';
import { AssistantService } from './assistant.service';

@Module({
  imports: [
    PrismaModule,
    AdminSettingsModule,
    PatientAreaModule,
    SchedulesModule,
    ServicesModule,
  ],
  controllers: [AiController],
  providers: [
    AiSessionService,
    AssistantProviders,
    AssistantTools,
    AssistantService,
  ],
  exports: [AssistantService],
})
export class AiModule {}
