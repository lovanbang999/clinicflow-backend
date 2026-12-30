import { Global, Module } from '@nestjs/common';
import { RedisModule } from 'src/core/redis/redis.module';
import { RedisService } from 'src/core/redis/redis.service';
import { I_ACCESS_REPOSITORY } from './interfaces/access.repository.interface';
import { I_AI_REPOSITORY } from './interfaces/ai.repository.interface';
import { I_BOOKING_REPOSITORY } from './interfaces/booking.repository.interface';
import { I_CATALOG_REPOSITORY } from './interfaces/catalog.repository.interface';
import { I_CLINICAL_REPOSITORY } from './interfaces/clinical.repository.interface';
import { I_FINANCE_REPOSITORY } from './interfaces/finance.repository.interface';
import { I_PROFILE_REPOSITORY } from './interfaces/profile.repository.interface';
import { I_SYSTEM_REPOSITORY } from './interfaces/system.repository.interface';
import { I_TOKEN_REPOSITORY } from './interfaces/token.repository.interface';
import { I_USER_REPOSITORY } from './interfaces/user.repository.interface';
import { I_VERIFICATION_REPOSITORY } from './interfaces/verification.repository.interface';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaAccessRepository } from './repositories/prisma-access.repository';
import { PrismaAiRepository } from './repositories/prisma-ai.repository';
import { PrismaBookingRepository } from './repositories/prisma-booking.repository';
import { PrismaCatalogRepository } from './repositories/prisma-catalog.repository';
import { PrismaClinicalRepository } from './repositories/prisma-clinical.repository';
import { PrismaFinanceRepository } from './repositories/prisma-finance.repository';
import { PrismaProfileRepository } from './repositories/prisma-profile.repository';
import { PrismaSystemRepository } from './repositories/prisma-system.repository';
import { PrismaTokenRepository } from './repositories/prisma-token.repository';
import { PrismaUserRepository } from './repositories/prisma-user.repository';
import { PrismaVerificationRepository } from './repositories/prisma-verification.repository';
import { PatientCodeService } from './patient-code.service';
import { SequenceService } from './sequence.service';
import { PatientMerger } from '../visits/patient-merge';
import { VisitOrders } from '../visits/visit-orders';
import { VisitRecords } from '../visits/visit-records';
import { VisitDesk } from '../visits/visit-desk';
import { VisitReader } from '../visits/visit-reader';
import { VisitStore } from '../visits/visit-store';

import { I_BOOKING_ANALYTICS_REPOSITORY } from './interfaces/booking-analytics.repository.interface';
import { I_FINANCE_ANALYTICS_REPOSITORY } from './interfaces/finance-analytics.repository.interface';
import { I_LAB_ORDER_REPOSITORY } from './interfaces/lab-order.repository.interface';
import { I_MEDICINE_REPOSITORY } from './interfaces/medicine.repository.interface';
import { I_QUEUE_REPOSITORY } from './interfaces/queue.repository.interface';
import { I_SCHEDULE_REPOSITORY } from './interfaces/schedule.repository.interface';
import { I_STAFF_REPOSITORY } from './interfaces/staff.repository.interface';
import { I_VISIT_ANALYTICS_REPOSITORY } from './interfaces/visit-analytics.repository.interface';
import { I_VISIT_SERVICE_ORDER_REPOSITORY } from './interfaces/visit-service-order.repository.interface';
import { PrismaBookingAnalyticsRepository } from './repositories/prisma-booking-analytics.repository';
import { PrismaFinanceAnalyticsRepository } from './repositories/prisma-finance-analytics.repository';
import { PrismaLabOrderRepository } from './repositories/prisma-lab-order.repository';
import { PrismaMedicineRepository } from './repositories/prisma-medicine.repository';
import { PrismaQueueRepository } from './repositories/prisma-queue.repository';
import { PrismaScheduleRepository } from './repositories/prisma-schedule.repository';
import { PrismaStaffRepository } from './repositories/prisma-staff.repository';
import { PrismaVisitAnalyticsRepository } from './repositories/prisma-visit-analytics.repository';
import { PrismaVisitServiceOrderRepository } from './repositories/prisma-visit-service-order.repository';
@Global()
@Module({
  imports: [PrismaModule, RedisModule],
  providers: [
    {
      provide: I_ACCESS_REPOSITORY,
      useClass: PrismaAccessRepository,
    },
    {
      provide: I_USER_REPOSITORY,
      useClass: PrismaUserRepository,
    },
    {
      provide: I_STAFF_REPOSITORY,
      useClass: PrismaStaffRepository,
    },
    {
      provide: I_TOKEN_REPOSITORY,
      useClass: PrismaTokenRepository,
    },
    {
      provide: I_VERIFICATION_REPOSITORY,
      useClass: PrismaVerificationRepository,
    },
    {
      provide: I_CATALOG_REPOSITORY,
      useClass: PrismaCatalogRepository,
    },
    {
      provide: I_BOOKING_REPOSITORY,
      useClass: PrismaBookingRepository,
    },
    {
      provide: I_SCHEDULE_REPOSITORY,
      useClass: PrismaScheduleRepository,
    },
    {
      provide: I_QUEUE_REPOSITORY,
      useClass: PrismaQueueRepository,
    },
    {
      provide: I_BOOKING_ANALYTICS_REPOSITORY,
      useClass: PrismaBookingAnalyticsRepository,
    },
    {
      provide: I_PROFILE_REPOSITORY,
      useClass: PrismaProfileRepository,
    },
    {
      provide: I_CLINICAL_REPOSITORY,
      useClass: PrismaClinicalRepository,
    },
    {
      provide: I_MEDICINE_REPOSITORY,
      useClass: PrismaMedicineRepository,
    },
    {
      provide: I_VISIT_ANALYTICS_REPOSITORY,
      useClass: PrismaVisitAnalyticsRepository,
    },
    {
      provide: I_VISIT_SERVICE_ORDER_REPOSITORY,
      useClass: PrismaVisitServiceOrderRepository,
    },
    {
      provide: I_LAB_ORDER_REPOSITORY,
      useClass: PrismaLabOrderRepository,
    },
    {
      provide: I_FINANCE_REPOSITORY,
      useClass: PrismaFinanceRepository,
    },
    {
      provide: I_FINANCE_ANALYTICS_REPOSITORY,
      useClass: PrismaFinanceAnalyticsRepository,
    },
    {
      provide: I_SYSTEM_REPOSITORY,
      useClass: PrismaSystemRepository,
    },
    {
      provide: I_AI_REPOSITORY,
      useClass: PrismaAiRepository,
    },
    SequenceService,
    PatientCodeService,
    VisitStore,
    VisitDesk,
    PatientMerger,
    VisitReader,
    VisitOrders,
    VisitRecords,
    RedisService,
  ],
  exports: [
    I_ACCESS_REPOSITORY,
    I_USER_REPOSITORY,
    I_STAFF_REPOSITORY,
    I_TOKEN_REPOSITORY,
    I_VERIFICATION_REPOSITORY,
    I_CATALOG_REPOSITORY,
    I_BOOKING_REPOSITORY,
    I_SCHEDULE_REPOSITORY,
    I_QUEUE_REPOSITORY,
    I_BOOKING_ANALYTICS_REPOSITORY,
    I_PROFILE_REPOSITORY,
    I_CLINICAL_REPOSITORY,
    I_MEDICINE_REPOSITORY,
    I_VISIT_ANALYTICS_REPOSITORY,
    I_VISIT_SERVICE_ORDER_REPOSITORY,
    I_LAB_ORDER_REPOSITORY,
    I_FINANCE_REPOSITORY,
    I_FINANCE_ANALYTICS_REPOSITORY,
    I_SYSTEM_REPOSITORY,
    I_AI_REPOSITORY,
    SequenceService,
    PatientCodeService,
    VisitStore,
    VisitDesk,
    PatientMerger,
    VisitReader,
    VisitOrders,
    VisitRecords,
    RedisModule,
    RedisService,
  ],
})
export class DatabaseModule {}
