import { forwardRef, Global, Module } from '@nestjs/common';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { AccessController } from './access.controller';
import { AuditService } from './audit.service';
import { EmergencyAccessService } from './emergency-access.service';
import { FamilyService } from './family.service';
import { PatientAccessService } from './patient-access.service';

@Global()
@Module({
  imports: [forwardRef(() => NotificationsModule)],
  controllers: [AccessController],
  providers: [
    AuditService,
    FamilyService,
    PatientAccessService,
    EmergencyAccessService,
  ],
  exports: [
    AuditService,
    FamilyService,
    PatientAccessService,
    EmergencyAccessService,
  ],
})
export class AccessModule {}
