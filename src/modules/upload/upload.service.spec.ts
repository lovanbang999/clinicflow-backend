import { Test, TestingModule } from '@nestjs/testing';
import { UploadService } from './upload.service';
import { CLOUDINARY } from 'src/core/storage/cloudinary.provider';
import { LabFileStorage } from 'src/core/storage/lab-file.storage';
import { ApiException } from 'src/common/exceptions/api.exception';
import { Writable } from 'stream';

interface MockCloudinary {
  uploader: {
    destroy: jest.Mock;
    upload_stream: jest.Mock;
  };
}

describe('UploadService', () => {
  let service: UploadService;
  let cloudinaryMock: MockCloudinary;
  let shouldFailStreamUpload = false;
  const labFileStorageMock = {
    save: jest.fn((_content: Buffer, ext: string) =>
      Promise.resolve(`stored${ext}`),
    ),
  };

  beforeEach(async () => {
    shouldFailStreamUpload = false;

    cloudinaryMock = {
      uploader: {
        destroy: jest.fn(),
        upload_stream: jest
          .fn()
          .mockImplementation(
            (
              options: { folder?: string },
              callback: (
                err: Error | null,
                res: { secure_url: string; public_id: string } | null,
              ) => void,
            ) => {
              const stream = new Writable({
                write(chunk, encoding, next) {
                  next();
                },
              });
              // Call callback asynchronously when stream finishes piping
              stream.on('finish', () => {
                if (shouldFailStreamUpload) {
                  callback(new Error('Cloudinary upload error'), null);
                } else {
                  callback(null, {
                    secure_url: `https://res.cloudinary.com/demo/image/upload/${options.folder || 'test'}/file.png`,
                    public_id: `${options.folder || 'test'}/file_public_id`,
                  });
                }
              });
              return stream;
            },
          ),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UploadService,
        { provide: CLOUDINARY, useValue: cloudinaryMock },
        { provide: LabFileStorage, useValue: labFileStorageMock },
      ],
    }).compile();

    service = module.get<UploadService>(UploadService);
  });

  const createMockFile = (
    originalname: string,
    mimetype: string,
    sizeBytes: number,
  ): Express.Multer.File => {
    const file = {
      fieldname: 'file',
      originalname,
      encoding: '7bit',
      mimetype,
      size: sizeBytes,
      destination: '',
      filename: '',
      path: '',
      buffer: Buffer.from('mock file content'),
    };
    return file as unknown as Express.Multer.File;
  };

  describe('validations', () => {
    it('should refuse the file if no file is provided', async () => {
      await expect(service.uploadIcon(undefined)).rejects.toThrow(
        new ApiException('UPLOAD.NO_FILE'),
      );
    });

    it('should sanitize file name characters', async () => {
      const file = createMockFile('my file#$123.png', 'image/png', 100);
      await service.uploadIcon(file);
      // ' ' (space), '#', and '$' should be replaced by '_'
      expect(file.originalname).toBe('my_file__123.png');
    });

    it('should refuse the file if file exceeds 5MB limit', async () => {
      const largeFile = createMockFile(
        'test.png',
        'image/png',
        5 * 1024 * 1024 + 1,
      );
      await expect(service.uploadIcon(largeFile)).rejects.toThrow(
        new ApiException('UPLOAD.TOO_LARGE'),
      );
    });

    it('should refuse the file if extension is not allowed', async () => {
      const badExtFile = createMockFile('test.exe', 'image/png', 100);
      await expect(service.uploadIcon(badExtFile)).rejects.toThrow(
        new ApiException('UPLOAD.TYPE_NOT_ALLOWED'),
      );
    });

    it('should reject SVG uploads on image endpoints to prevent XSS', async () => {
      const svgFile = createMockFile('evil.svg', 'image/svg+xml', 100);
      await expect(service.uploadAvatar(svgFile)).rejects.toThrow(
        'UPLOAD.TYPE_NOT_ALLOWED',
      );
    });

    it('should refuse the file if MIME type is not allowed', async () => {
      const badMimeFile = createMockFile('test.png', 'application/json', 100);
      await expect(service.uploadIcon(badMimeFile)).rejects.toThrow(
        new ApiException('UPLOAD.TYPE_NOT_ALLOWED'),
      );
    });
  });

  describe('uploadIcon', () => {
    it('should upload icon to smart-clinic/icons folder successfully', async () => {
      const file = createMockFile('icon.png', 'image/png', 1024);
      const result = await service.uploadIcon(file);

      expect(cloudinaryMock.uploader.upload_stream).toHaveBeenCalledWith(
        {
          folder: 'smart-clinic/icons',
          resource_type: 'image',
          unique_filename: true,
          overwrite: false,
        },
        expect.any(Function),
      );
      expect(result.url).toContain('smart-clinic/icons');
      expect(result.publicId).toBe('smart-clinic/icons/file_public_id');
    });

    it('should throw error if Cloudinary upload fails', async () => {
      shouldFailStreamUpload = true;
      const file = createMockFile('icon.png', 'image/png', 1024);
      await expect(service.uploadIcon(file)).rejects.toThrow(
        'Cloudinary upload error',
      );
    });
  });

  describe('uploadAvatar', () => {
    it('should upload avatar to smart-clinic/avatars folder', async () => {
      const file = createMockFile('avatar.jpg', 'image/jpeg', 1024);
      const result = await service.uploadAvatar(file);

      expect(cloudinaryMock.uploader.upload_stream).toHaveBeenCalledWith(
        {
          folder: 'smart-clinic/avatars',
          resource_type: 'image',
          unique_filename: true,
          overwrite: false,
        },
        expect.any(Function),
      );
      expect(result.url).toContain('smart-clinic/avatars');
    });
  });

  describe('uploadLabResult', () => {
    it.each([
      ['result.pdf', 'application/pdf', '.pdf'],
      ['result.PNG', 'image/png', '.png'],
    ])('should keep %s on the clinic server', async (name, mime, ext) => {
      const file = createMockFile(name, mime, 1024);
      const result = await service.uploadLabResult(file);

      expect(labFileStorageMock.save).toHaveBeenCalledWith(file.buffer, ext);
      expect(result).toEqual({
        url: `/lab-files/stored${ext}`,
        publicId: `stored${ext}`,
      });
      expect(cloudinaryMock.uploader.upload_stream).not.toHaveBeenCalled();
    });
  });
});
