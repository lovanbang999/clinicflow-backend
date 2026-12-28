import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getBrandName } from './config/brand.config';
import { getHttpCorsOptions } from './config/cors.config';
import {
  isSwaggerEnabled,
  setupSwagger,
  SWAGGER_PATH,
} from './config/swagger.config';
import { HttpExceptionFilter } from './core/filters/http-exception.filter';
import { PrismaExceptionFilter } from './core/filters/prisma-exception.filter';
import { ValidationPipe } from './core/pipes/validation.pipe';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Behind a proxy, the visitor's address comes from the header the proxy sets
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || false);

  app.use(helmet());
  app.enableCors(getHttpCorsOptions());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter(), new PrismaExceptionFilter());

  const enableSwagger = isSwaggerEnabled();
  if (enableSwagger) setupSwagger(app);

  const port = process.env.PORT || 3000;
  await app.listen(port);

  const url = `http://localhost:${port}`;
  new Logger('Bootstrap').log(
    `${getBrandName()} API running on ${url} (${process.env.NODE_ENV || 'development'})${enableSwagger ? ` | Docs: ${url}/${SWAGGER_PATH}` : ''}`,
  );
}

void bootstrap();
