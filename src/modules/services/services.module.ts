import { Module } from '@nestjs/common';
import { ServicesService } from './services.service';
import { ServicesController } from './services.controller';
import { UploadModule } from 'src/modules/upload/upload.module';
import { DatabaseModule } from 'src/core/database/database.module';

@Module({
  imports: [UploadModule, DatabaseModule],
  controllers: [ServicesController],
  providers: [ServicesService],
  exports: [ServicesService],
})
export class ServicesModule {}
