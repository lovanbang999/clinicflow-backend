import { Module } from '@nestjs/common';
import { StorageModule } from 'src/core/storage/storage.module';
import { LabFilesController } from './lab-files.controller';
import { LabFilesService } from './lab-files.service';

@Module({
  imports: [StorageModule],
  controllers: [LabFilesController],
  providers: [LabFilesService],
})
export class LabFilesModule {}
