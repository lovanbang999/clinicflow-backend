import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/core/database/database.module';
import { BillingService } from './billing.service';

@Module({
  imports: [DatabaseModule],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
