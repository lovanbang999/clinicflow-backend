import { Module, forwardRef } from '@nestjs/common';
import { LabOrdersService } from './lab-orders.service';
import { LabOrdersController } from './lab-orders.controller';
import { LabOrdersGateway } from './lab-orders.gateway';
import { DatabaseModule } from 'src/core/database/database.module';
import { BillingModule } from 'src/modules/billing/billing.module';
import { MedicalRecordsModule } from 'src/modules/medical-records/medical-records.module';
import { AuthModule } from 'src/modules/auth/auth.module';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    forwardRef(() => BillingModule),
    forwardRef(() => MedicalRecordsModule),
  ],
  controllers: [LabOrdersController],
  providers: [LabOrdersService, LabOrdersGateway],
  exports: [LabOrdersService, LabOrdersGateway],
})
export class LabOrdersModule {}
