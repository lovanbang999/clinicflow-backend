import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TransformInterceptor } from './core/interceptors/transform.interceptor';
import { LoggingInterceptor } from './core/interceptors/logging.interceptor';
import { PrismaModule } from './core/database/prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ServicesModule } from './modules/services/services.module';
import { SchedulesModule } from './modules/schedules/schedules.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { QueueModule } from './modules/queue/queue.module';
import { SuggestionsModule } from './modules/suggestions/suggestions.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { JwtAuthGuard } from './core/guards/jwt-auth.guard';
import { RateLimitGuard } from './core/guards/rate-limit.guard';
import { PermissionsGuard } from './core/guards/permissions.guard';
import { RedactInterceptor } from './core/interceptors/redact.interceptor';
import { localeMiddleware } from './common/i18n/locale';
import { CatalogueModule } from './modules/catalogue/catalogue.module';
import { TranslateInterceptor } from './modules/catalogue/translate.interceptor';
import { AccessModule } from './modules/access/access.module';
import { UploadModule } from './modules/upload/upload.module';
import { AdminModule } from './modules/admin/admin.module';
import { MedicalRecordsModule } from './modules/medical-records/medical-records.module';
import { LabFilesModule } from './modules/lab-files/lab-files.module';
import { LabOrdersModule } from './modules/lab-orders/lab-orders.module';
import { BillingModule } from './modules/billing/billing.module';
import { ReceptionistAnalyticsModule } from './modules/receptionist/analytics/receptionist-analytics.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { CashModule } from './modules/cash/cash.module';
import { PharmacyModule } from './modules/pharmacy/pharmacy.module';
import { SafetyModule } from './modules/safety/safety.module';
import { PatientsModule } from './modules/patients/patients.module';
import { VisitsModule } from './modules/visits/visits.module';
import { VisitServiceOrdersModule } from './modules/visit-service-orders/visit-service-orders.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AiModule } from './modules/ai/ai.module';
import { PublicSiteModule } from './modules/public-site/public-site.module';
import { ManagementModule } from './modules/management/management.module';
import { OversightModule } from './modules/oversight/oversight.module';
import { PriceListModule } from './modules/price-list/price-list.module';
import { PatientAreaModule } from './modules/patient-area/patient-area.module';
import { DisplaysModule } from './modules/displays/displays.module';
import { DevMessagesModule } from './modules/dev-messages/dev-messages.module';
import { ConnectionsModule } from './modules/connections/connections.module';
import { ConnectionProvidersModule } from './core/connections/connections.module';
import { MessagesModule } from './core/messages/messages.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { validateEnv } from './config/env.validation';
import { throttlerConfig } from './config/throttler.config';

@Module({
  controllers: [AppController],
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot(throttlerConfig),
    ScheduleModule.forRoot(),

    // Global modules
    PrismaModule,
    CatalogueModule,
    MessagesModule,
    ConnectionProvidersModule,

    // Feature modules
    AuthModule,
    AccessModule,
    UsersModule,
    UploadModule,
    ServicesModule,
    SchedulesModule,
    BookingsModule,
    QueueModule,
    SuggestionsModule,
    NotificationsModule,
    AdminModule,
    MedicalRecordsModule,
    LabOrdersModule,
    LabFilesModule,
    BillingModule,
    ReceptionistAnalyticsModule,
    VisitsModule,
    PatientsModule,
    AppointmentsModule,
    CashModule,
    ConnectionsModule,
    PharmacyModule,
    SafetyModule,
    VisitServiceOrdersModule,
    CategoriesModule,
    AnalyticsModule,
    AiModule,
    PublicSiteModule,
    ManagementModule,
    PriceListModule,
    OversightModule,
    PatientAreaModule,
    DisplaysModule,
    DevMessagesModule,
  ],
  providers: [
    AppService,
    // Global guard - apply JWT auth to all routes by default
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    // Rate limiter: after the token is checked, so it can count per person
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
    // Then check that the signed-in person may call this endpoint
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    // Global interceptor for request logging
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    // Global interceptor for standard API responses mapping
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    // The last ones run first on the way out: take out, then translate the rest
    {
      provide: APP_INTERCEPTOR,
      useClass: TranslateInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RedactInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(localeMiddleware).forRoutes('*');
  }
}
