import { Module, forwardRef } from '@nestjs/common';
import { MedicalRecordsService } from './medical-records.service';
import { MedicalRecordsController } from './medical-records.controller';
import { DatabaseModule } from 'src/core/database/database.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { BillingModule } from 'src/modules/billing/billing.module';
import { QueueModule } from 'src/modules/queue/queue.module';

@Module({
  imports: [
    DatabaseModule,
    NotificationsModule,
    forwardRef(() => BillingModule),
    QueueModule,
  ],
  controllers: [MedicalRecordsController],
  providers: [MedicalRecordsService],
  exports: [MedicalRecordsService],
})
export class MedicalRecordsModule {}
