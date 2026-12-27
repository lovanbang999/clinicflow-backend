import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/core/database/database.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { PatientsService } from './services/patients.service';
import { TechniciansService } from './services/technicians.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [UsersController],
  providers: [UsersService, TechniciansService, PatientsService],
  exports: [UsersService, TechniciansService, PatientsService],
})
export class UsersModule {}
