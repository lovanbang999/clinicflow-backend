import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { extname, join, resolve } from 'path';

/** Stored in `resultFileUrl`; the frontend fetches it through the API. */
export const LAB_FILE_URL_PREFIX = '/lab-files/';

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const FILE_NAME = /^[0-9a-f]{32}\.(png|jpe?g|webp|pdf|docx)$/;

/** Lab result files on the clinic's own disk, outside any public folder. */
@Injectable()
export class LabFileStorage {
  readonly dir: string;

  constructor(config: ConfigService) {
    this.dir = resolve(
      config.get<string>('LAB_FILES_DIR') || 'storage/lab-files',
    );
  }

  isValidName(name: string): boolean {
    return FILE_NAME.test(name);
  }

  contentType(name: string): string {
    return CONTENT_TYPES[extname(name)] ?? 'application/octet-stream';
  }

  async save(content: Buffer, extension: string): Promise<string> {
    const name = `${randomBytes(16).toString('hex')}${extension}`;
    if (!this.isValidName(name)) {
      throw new Error(`Unsupported lab file extension: ${extension}`);
    }
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await writeFile(join(this.dir, name), content, { flag: 'wx', mode: 0o600 });
    return name;
  }

  /** Returns null when the file does not exist. */
  async read(name: string): Promise<Buffer | null> {
    if (!this.isValidName(name)) return null;
    try {
      return await readFile(join(this.dir, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
}
