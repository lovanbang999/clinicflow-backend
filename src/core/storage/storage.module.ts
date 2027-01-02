import { Module } from '@nestjs/common';
import { CloudinaryProvider } from './cloudinary.provider';
import { LabFileStorage } from './lab-file.storage';

@Module({
  providers: [CloudinaryProvider, LabFileStorage],
  exports: [CloudinaryProvider, LabFileStorage],
})
export class StorageModule {}
