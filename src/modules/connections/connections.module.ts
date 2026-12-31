import { Module } from '@nestjs/common';
import { AdminSettingsModule } from 'src/modules/admin/settings/admin-settings.module';
import { ConnectionWorker } from './connection-worker';
import {
  ConnectionsController,
  DevSimulatorController,
} from './connections.controller';
import { ConnectionsService } from './connections.service';
import { InvoiceHandler } from './invoice.handler';
import { MessageHandler } from './message.handler';
import { PrescriptionHandler } from './prescription.handler';
import { SignatureHandler } from './signature.handler';

@Module({
  imports: [AdminSettingsModule],
  controllers: [ConnectionsController, DevSimulatorController],
  providers: [
    ConnectionsService,
    ConnectionWorker,
    SignatureHandler,
    PrescriptionHandler,
    InvoiceHandler,
    MessageHandler,
  ],
})
export class ConnectionsModule {}
