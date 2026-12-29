import { Global, Module } from '@nestjs/common';
import { PrismaModule } from 'src/core/database/prisma/prisma.module';
import { CatalogueController } from './catalogue.controller';
import { CatalogueTranslationsService } from './catalogue-translations.service';

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [CatalogueController],
  providers: [CatalogueTranslationsService],
  exports: [CatalogueTranslationsService],
})
export class CatalogueModule {}
