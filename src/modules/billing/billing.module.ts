import { Module, forwardRef } from '@nestjs/common';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { LabOrdersModule } from 'src/modules/lab-orders/lab-orders.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { QueueModule } from 'src/modules/queue/queue.module';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { BillingWorkspaceService } from './services/billing-workspace.service';
import { InvoiceExportService } from './services/invoice-export.service';

@Module({
  imports: [
    PrismaModule,
    NotificationsModule,
    forwardRef(() => LabOrdersModule),
    QueueModule,
  ],

  controllers: [BillingController],
  providers: [BillingService, BillingWorkspaceService, InvoiceExportService],
  exports: [BillingService, BillingWorkspaceService, InvoiceExportService],
})
export class BillingModule {}
