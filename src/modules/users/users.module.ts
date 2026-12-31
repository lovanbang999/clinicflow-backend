import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/core/database/database.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { AuthModule } from 'src/modules/auth/auth.module';
import { TeamService } from './services/team.service';
import { StaffService } from './services/staff.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DatabaseModule, AuthModule, NotificationsModule],
  controllers: [UsersController],
  providers: [UsersService, StaffService, TeamService],
  exports: [UsersService, StaffService, TeamService],
})
export class UsersModule {}
