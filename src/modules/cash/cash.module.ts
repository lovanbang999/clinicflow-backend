import { Module } from '@nestjs/common';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';
import { TaxInvoicesController } from './tax-invoices.controller';
import { TaxInvoicesService } from './tax-invoices.service';

@Module({
  controllers: [ShiftsController, TaxInvoicesController],
  providers: [ShiftsService, TaxInvoicesService],
})
export class CashModule {}
