import { Module, forwardRef } from '@nestjs/common';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { AuthModule } from 'src/modules/auth/auth.module';
import { NotificationsService } from './notifications.service';
import { MailService } from './mail.service';
import { BookingReminderService } from './booking-reminder.service';
import { NotificationsController } from './notifications.controller';

import { NotificationsGateway } from './notifications.gateway';

import { NotificationsCleanupService } from './notifications-cleanup.service';

@Module({
  imports: [PrismaModule, forwardRef(() => AuthModule)],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    MailService,
    BookingReminderService,
    NotificationsGateway,
    NotificationsCleanupService,
  ],
  exports: [NotificationsService, MailService],
})
export class NotificationsModule {}
