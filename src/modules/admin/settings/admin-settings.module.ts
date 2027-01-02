import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { AdminSettingsController } from './admin-settings.controller';
import { ClinicProfileController } from './clinic-profile.controller';
import { AdminSettingsService } from './admin-settings.service';

@Module({
  imports: [PrismaModule],
  controllers: [AdminSettingsController, ClinicProfileController],
  providers: [AdminSettingsService],
  exports: [AdminSettingsService],
})
export class AdminSettingsModule {}
