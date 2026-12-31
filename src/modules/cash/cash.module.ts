import { Module } from '@nestjs/common';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { VisitsModule } from 'src/modules/visits/visits.module';
import { QrPaymentsController } from './qr-payments.controller';
import { QrPaymentsService } from './qr-payments.service';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';
import { TaxInvoicesController } from './tax-invoices.controller';
import { TaxInvoicesService } from './tax-invoices.service';

@Module({
  imports: [AdminSettingsModule, VisitsModule],
  controllers: [ShiftsController, TaxInvoicesController, QrPaymentsController],
  providers: [ShiftsService, TaxInvoicesService, QrPaymentsService],
})
export class CashModule {}
