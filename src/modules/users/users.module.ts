import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/core/database/database.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { AuthModule } from 'src/modules/auth/auth.module';
import { PatientsService } from './services/patients.service';
import { StaffService } from './services/staff.service';
import { TechniciansService } from './services/technicians.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DatabaseModule, AuthModule, NotificationsModule],
  controllers: [UsersController],
  providers: [UsersService, StaffService, TechniciansService, PatientsService],
  exports: [UsersService, StaffService, TechniciansService, PatientsService],
})
export class UsersModule {}
