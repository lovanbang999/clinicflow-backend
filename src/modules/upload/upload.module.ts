import { Module } from '@nestjs/common';
import { UploadService } from './upload.service';
import { UploadController } from './upload.controller';
import { StorageModule } from 'src/core/storage/storage.module';
import { UsersModule } from 'src/modules/users/users.module';

@Module({
  imports: [StorageModule, UsersModule],
  controllers: [UploadController],
  providers: [UploadService],
  exports: [UploadService],
})
export class UploadModule {}
