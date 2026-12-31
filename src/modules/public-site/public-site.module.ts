import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { AiModule } from 'src/modules/ai/ai.module';
import { PatientAreaModule } from 'src/modules/patient-area/patient-area.module';
import { SchedulesModule } from 'src/modules/schedules/schedules.module';
import { PublicSiteController } from './public-site.controller';
import { PublicSiteService } from './public-site.service';

@Module({
  imports: [
    PrismaModule,
    AdminSettingsModule,
    AiModule,
    PatientAreaModule,
    SchedulesModule,
  ],
  controllers: [PublicSiteController],
  providers: [PublicSiteService],
})
export class PublicSiteModule {}
