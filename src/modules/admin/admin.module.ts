import { Module } from '@nestjs/common';
import { AdminPatientsModule } from './patients/admin-patients.module';
import { AdminSettingsModule } from './settings/admin-settings.module';
import { AdminSchedulesModule } from './schedules/admin-schedules.module';
import { AdminUsersModule } from './users/admin-users.module';
import { AdminRoomsModule } from './rooms/admin-rooms.module';

@Module({
  imports: [
    AdminUsersModule,
    AdminSchedulesModule,
    AdminPatientsModule,
    AdminRoomsModule,
    AdminSettingsModule,
  ],
  exports: [
    AdminUsersModule,
    AdminSchedulesModule,
    AdminPatientsModule,
    AdminRoomsModule,
    AdminSettingsModule,
  ],
})
export class AdminModule {}
