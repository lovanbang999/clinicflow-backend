import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { getBrandName } from './brand.config';

export const SWAGGER_PATH = 'api-docs';

export function isSwaggerEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' ||
    process.env.ENABLE_SWAGGER === 'true'
  );
}

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle(`${getBrandName()} API`)
    .setDescription(
      `API documentation for the ${getBrandName()} appointment system`,
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Enter JWT token',
        in: 'header',
      },
      'JWT-auth',
    )
    .addTag('auth', 'Authentication endpoints')
    .addTag('users', 'User management')
    .addTag('services', 'Clinic services')
    .addTag('schedules', 'Doctor schedules')
    .addTag('bookings', 'Appointment bookings')
    .addTag('queue', 'Queue management')
    .addTag('suggestions', 'Smart suggestions')
    .addTag('admin - dashboard', 'Admin dashboard')
    .addTag('admin - users', 'Admin users')
    .addTag('admin - doctors', 'Admin doctors')
    .addTag('admin - services', 'Admin services')
    .addTag('admin - schedules', 'Admin schedules')
    .addTag('admin - patients', 'Admin patients')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}
