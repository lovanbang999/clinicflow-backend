import { Module } from '@nestjs/common';
import { AdminSettingsModule } from './settings/admin-settings.module';
import { AdminUsersModule } from './users/admin-users.module';
import { AdminRoomsModule } from './rooms/admin-rooms.module';

@Module({
  imports: [AdminUsersModule, AdminRoomsModule, AdminSettingsModule],
  exports: [AdminUsersModule, AdminRoomsModule, AdminSettingsModule],
})
export class AdminModule {}
