import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as CloudinaryType } from 'cloudinary';
import { createHash } from 'crypto';
import { appendFile, mkdir, readFile } from 'fs/promises';
import { join } from 'path';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { CLOUDINARY } from 'src/core/storage/cloudinary.provider';
import {
  LAB_FILE_URL_PREFIX,
  LabFileStorage,
} from 'src/core/storage/lab-file.storage';

const CLOUDINARY_HOST = 'res.cloudinary.com';
// Existing files are stored under this old name. Keep it until REL-03 has moved them.
const REMOTE_FOLDER = 'smart-clinic/lab-results/';
const DOWNLOAD_TIMEOUT_MS = 30_000;

/** Which local copy each remote file became. Kept next to the files. */
const MANIFEST = 'cloudinary-migration.jsonl';

type RemoteFile = { publicId: string; resourceType: 'image' | 'raw' };
type Copied = { url: string; name: string; sha256: string };
type ResultRow = {
  table: 'labResult' | 'visitServiceOrder';
  id: string;
  resultFileUrl: string;
  updatedAt: Date;
};

export type MigrationReport = {
  results: number;
  files: number;
  done: number;
  failures: { url: string; reason: string }[];
};

const sha256 = (content: Buffer) =>
  createHash('sha256').update(content).digest('hex');

/** The old uploads often have no usable extension, so look at the content. */
export function detectExtension(content: Buffer): string | null {
  const text = content.subarray(0, 12).toString('latin1');
  if (text.startsWith('%PDF-')) return '.pdf';
  if (text.startsWith('\x89PNG\r\n')) return '.png';
  if (text.startsWith('\xff\xd8\xff')) return '.jpg';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return '.webp';
  if (text.startsWith('PK\x03\x04') && content.includes('word/')) {
    return '.docx';
  }
  return null;
}

/** Returns null when the link is not a lab file this app uploaded. */
export function parseRemoteUrl(
  link: string,
  cloudName: string,
): RemoteFile | null {
  if (!URL.canParse(link)) return null;
  const { protocol, hostname, pathname } = new URL(link);
  if (protocol !== 'https:' || hostname !== CLOUDINARY_HOST) return null;

  const match = /^\/([^/]+)\/(image|raw)\/upload\/(?:v\d+\/)?(.+)$/.exec(
    pathname,
  );
  if (!match || match[1] !== cloudName) return null;

  const resourceType = match[2] as RemoteFile['resourceType'];
  const path = decodeURIComponent(match[3]);
  if (!path.startsWith(REMOTE_FOLDER)) return null;
  return {
    resourceType,
    publicId: resourceType === 'image' ? path.replace(/\.\w+$/, '') : path,
  };
}

const splitUrls = (value: string) => value.split(',').filter(Boolean);
const isRemote = (url: string) => url.includes(CLOUDINARY_HOST);

/** Moves old lab result files from Cloudinary to the clinic's own server. */
@Injectable()
export class LabFileMigration {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LabFileStorage,
    private readonly config: ConfigService,
    @Inject(CLOUDINARY) private readonly cloudinary: typeof CloudinaryType,
  ) {}

  /** Changes nothing. Lists what `copy` would handle. */
  async preview(): Promise<MigrationReport> {
    const rows = await this.findRows();
    const urls = this.remoteUrls(rows);
    const failures = urls
      .filter((url) => !this.parse(url))
      .map((url) => ({ url, reason: 'not a lab file of this app' }));
    return { results: rows.length, files: urls.length, done: 0, failures };
  }

  /** Copies the files and points the results at the copies. Safe to run again. */
  async copy(): Promise<MigrationReport> {
    const rows = await this.findRows();
    const urls = this.remoteUrls(rows);
    const copied = await this.readManifest();
    const failures: MigrationReport['failures'] = [];

    for (const url of urls) {
      try {
        const existing = copied.get(url);
        if (existing && (await this.isIntact(existing))) continue;
        copied.set(url, await this.copyFile(url));
      } catch (error) {
        copied.delete(url);
        failures.push({ url, reason: (error as Error).message });
      }
    }

    for (const row of rows) {
      const next = splitUrls(row.resultFileUrl)
        .map((url) => {
          const file = copied.get(url);
          return file ? `${LAB_FILE_URL_PREFIX}${file.name}` : url;
        })
        .join(',');
      if (next === row.resultFileUrl) continue;
      if (!(await this.updateRow(row, next))) {
        failures.push({
          url: row.resultFileUrl,
          reason: `result ${row.id} changed meanwhile, run again`,
        });
      }
    }

    const done = urls.filter((url) => copied.has(url)).length;
    return { results: rows.length, files: urls.length, done, failures };
  }

  /** Deletes for good the Cloudinary originals that have an intact copy in use. */
  async deleteRemote(): Promise<MigrationReport> {
    const inUse = new Set(this.remoteUrls(await this.findRows()));
    const files = [...(await this.readManifest()).values()];
    const failures: MigrationReport['failures'] = [];
    let done = 0;

    for (const file of files) {
      try {
        const remote = this.parse(file.url);
        if (!remote) throw new Error('not a lab file of this app');
        if (inUse.has(file.url)) {
          throw new Error('a result still uses the Cloudinary link');
        }
        if (!(await this.isIntact(file))) {
          throw new Error('the local copy is missing or damaged');
        }
        const { result } = (await this.cloudinary.uploader.destroy(
          remote.publicId,
          { resource_type: remote.resourceType, invalidate: true },
        )) as { result: string };
        if (result !== 'ok' && result !== 'not found') {
          throw new Error(`Cloudinary answered "${result}"`);
        }
        done++;
      } catch (error) {
        failures.push({ url: file.url, reason: (error as Error).message });
      }
    }
    return { results: 0, files: files.length, done, failures };
  }

  private parse(url: string): RemoteFile | null {
    return parseRemoteUrl(
      url,
      this.config.get<string>('CLOUDINARY_CLOUD_NAME') ?? '',
    );
  }

  private remoteUrls(rows: ResultRow[]): string[] {
    return [
      ...new Set(
        rows.flatMap((row) => splitUrls(row.resultFileUrl)).filter(isRemote),
      ),
    ];
  }

  private async findRows(): Promise<ResultRow[]> {
    const query = {
      where: { resultFileUrl: { contains: CLOUDINARY_HOST } },
      select: { id: true, resultFileUrl: true, updatedAt: true },
    };
    const [results, orders] = await Promise.all([
      this.prisma.labResult.findMany(query),
      this.prisma.visitServiceOrder.findMany(query),
    ]);
    return [
      ...results.map((row) => ({ ...row, table: 'labResult' as const })),
      ...orders.map((row) => ({ ...row, table: 'visitServiceOrder' as const })),
    ].map((row) => ({ ...row, resultFileUrl: row.resultFileUrl ?? '' }));
  }

  /** Returns false when someone changed the files since they were read. */
  private async updateRow(row: ResultRow, next: string): Promise<boolean> {
    const query = {
      where: { id: row.id, resultFileUrl: row.resultFileUrl },
      // The result itself did not change, so its date must not either.
      data: { resultFileUrl: next, updatedAt: row.updatedAt },
    };
    const { count } =
      row.table === 'labResult'
        ? await this.prisma.labResult.updateMany(query)
        : await this.prisma.visitServiceOrder.updateMany(query);
    return count === 1;
  }

  private async copyFile(url: string): Promise<Copied> {
    const remote = this.parse(url);
    if (!remote) throw new Error('not a lab file of this app');

    const content = await this.download(url, remote);
    const extension = detectExtension(content);
    if (!extension) throw new Error('unknown file content');

    const name = await this.storage.save(content, extension);
    const file = { url, name, sha256: sha256(content) };
    if (!(await this.isIntact(file))) throw new Error('the copy is damaged');
    await appendFile(this.manifestPath(), `${JSON.stringify(file)}\n`, {
      mode: 0o600,
    });
    return file;
  }

  private async download(url: string, remote: RemoteFile): Promise<Buffer> {
    let response = await this.fetchFile(url);
    if (response.status === 401) {
      // Cloudinary blocks public PDF links on some accounts. A signed link works.
      const format =
        remote.resourceType === 'image' ? (url.split('.').pop() ?? '') : '';
      response = await this.fetchFile(
        this.cloudinary.utils.private_download_url(remote.publicId, format, {
          resource_type: remote.resourceType,
          type: 'upload',
        }),
      );
    }
    if (!response.ok) throw new Error(`download failed: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  private fetchFile(url: string): Promise<Response> {
    return fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  }

  private async isIntact(file: Copied): Promise<boolean> {
    const content = await this.storage.read(file.name);
    return content !== null && sha256(content) === file.sha256;
  }

  private manifestPath(): string {
    return join(this.storage.dir, MANIFEST);
  }

  private async readManifest(): Promise<Map<string, Copied>> {
    await mkdir(this.storage.dir, { recursive: true, mode: 0o700 });
    const text = await readFile(this.manifestPath(), 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      },
    );
    const files = text
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Copied);
    return new Map(files.map((file) => [file.url, file]));
  }
}
