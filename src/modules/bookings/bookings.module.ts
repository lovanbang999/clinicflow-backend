import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/core/database/database.module';
import { VisitsModule } from 'src/modules/visits/visits.module';
import { BillingModule } from 'src/modules/billing/billing.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { QueueModule } from 'src/modules/queue/queue.module';
import { BookingsCronService } from './bookings-cron.service';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { BookingCreationService } from './services/booking-creation.service';
import { BookingNotificationService } from './services/booking-notification.service';
import { BookingValidatorService } from './services/booking-validator.service';

@Module({
  imports: [
    DatabaseModule,
    NotificationsModule,
    QueueModule,
    BillingModule,
    VisitsModule,
  ],
  controllers: [BookingsController],
  providers: [
    BookingsService,
    BookingCreationService,
    BookingsCronService,
    BookingValidatorService,
    BookingNotificationService,
  ],
  exports: [
    BookingNotificationService,
    BookingsService,
    BookingCreationService,
  ],
})
export class BookingsModule {}
