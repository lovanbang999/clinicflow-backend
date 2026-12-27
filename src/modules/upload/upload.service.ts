import {
  Injectable,
  BadRequestException,
  Inject,
  Logger,
} from '@nestjs/common';
import { extname } from 'path';
import * as streamifier from 'streamifier';
import { v2 as CloudinaryType } from 'cloudinary';
import { CLOUDINARY } from 'src/core/storage/cloudinary.provider';

type UploadResult = {
  url: string; // secure URL of the uploaded image
  publicId: string; // Cloudinary public ID of the uploaded image
};

type UploadValidationConfig = {
  allowedExtensions: readonly string[];
  allowedMimeTypes: readonly string[];
  maxFileSize: number;
  maxSizeLabel: string;
};

const IMAGE_UPLOAD_CONFIG: UploadValidationConfig = {
  allowedExtensions: ['.png', '.jpg', '.jpeg', '.webp'],
  allowedMimeTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
  maxFileSize: 5 * 1024 * 1024,
  maxSizeLabel: '5MB',
};

const LAB_RESULT_UPLOAD_CONFIG: UploadValidationConfig = {
  allowedExtensions: ['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.docx'],
  allowedMimeTypes: [
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  maxFileSize: 10 * 1024 * 1024,
  maxSizeLabel: '10MB',
};

@Injectable()
export class UploadService {
  constructor(
    @Inject(CLOUDINARY) private readonly cloudinary: typeof CloudinaryType,
  ) {}

  private readonly logger = new Logger(UploadService.name);

  async uploadIcon(
    file: Express.Multer.File | undefined,
  ): Promise<UploadResult> {
    this.validateFile(file, IMAGE_UPLOAD_CONFIG);

    if (!file) {
      throw new BadRequestException('No file provided');
    }

    return this.uploadBufferToCloudinary(file, 'smart-clinic/icons');
  }

  async deleteIcon(publicId: string | null | undefined): Promise<void> {
    return this.deleteFromCloudinary(publicId);
  }

  async uploadAvatar(
    file: Express.Multer.File | undefined,
  ): Promise<UploadResult> {
    this.validateFile(file, IMAGE_UPLOAD_CONFIG);

    if (!file) {
      throw new BadRequestException('No file provided');
    }

    return this.uploadBufferToCloudinary(file, 'smart-clinic/avatars');
  }

  async uploadLabResult(
    file: Express.Multer.File | undefined,
  ): Promise<UploadResult> {
    this.validateFile(file, LAB_RESULT_UPLOAD_CONFIG);
    if (!file) throw new BadRequestException('No file provided');

    return this.uploadBufferToCloudinary(
      file,
      'smart-clinic/lab-results',
      file.mimetype.includes('pdf') || file.mimetype.includes('word')
        ? 'auto'
        : 'image',
    );
  }

  async deleteAvatar(publicId: string | null | undefined): Promise<void> {
    return this.deleteFromCloudinary(publicId);
  }

  // --- HELPER METHODS ---
  private async deleteFromCloudinary(
    publicId: string | null | undefined,
  ): Promise<void> {
    if (!publicId) return;

    try {
      await this.cloudinary.uploader.destroy(publicId, {
        invalidate: true,
      });
    } catch (e) {
      this.logger.warn(
        `Cloudinary delete failed for publicId: ${publicId}`,
        e instanceof Error ? e.message : String(e),
      );
    }
  }

  private async uploadBufferToCloudinary(
    file: Express.Multer.File,
    folder: string,
    resourceType: 'image' | 'video' | 'raw' | 'auto' = 'image',
  ): Promise<UploadResult> {
    const toError = (e: unknown, fallback: string) =>
      e instanceof Error ? e : new Error(typeof e === 'string' ? e : fallback);

    return new Promise<UploadResult>((resolve, reject) => {
      const uploadStream = this.cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: resourceType,
          unique_filename: true,
          overwrite: false,
        },
        (error, result) => {
          if (error) {
            reject(toError(error, 'Cloudinary upload failed'));
            return;
          }

          if (!result) {
            reject(new Error('Cloudinary upload failed: empty result'));
            return;
          }

          resolve({
            url: result.secure_url,
            publicId: result.public_id,
          });
        },
      );

      streamifier.createReadStream(file.buffer).pipe(uploadStream);
    });
  }

  private validateFile(
    file: Express.Multer.File | undefined,
    config: UploadValidationConfig,
  ): void {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    if (file.originalname) {
      file.originalname = file.originalname
        .trim()
        .replace(/[^a-zA-Z0-9.\-_]/g, '_');
    }

    if (file.size > config.maxFileSize) {
      throw new BadRequestException(
        `File size exceeds ${config.maxSizeLabel} limit`,
      );
    }

    const ext = extname(file.originalname).toLowerCase();
    if (!config.allowedExtensions.includes(ext)) {
      throw new BadRequestException(
        `Invalid file type. Allowed types: ${config.allowedExtensions.join(', ')}`,
      );
    }

    if (!config.allowedMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException('Invalid file MIME type');
    }
  }
}
