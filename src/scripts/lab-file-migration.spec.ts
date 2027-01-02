import { ConfigService } from '@nestjs/config';
import { mkdtemp, readdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { LabFileStorage } from 'src/core/storage/lab-file.storage';
import {
  detectExtension,
  LabFileMigration,
  parseRemoteUrl,
} from './lab-file-migration';

const BASE = 'https://res.cloudinary.com/clinic';
const PDF = `${BASE}/image/upload/v1/smart-clinic/lab-results/a.pdf`;
const PNG = `${BASE}/image/upload/v1/smart-clinic/lab-results/b.png`;
const LOCAL = /^\/lab-files\/[0-9a-f]{32}\.(pdf|png)$/;

type Row = { id: string; resultFileUrl: string; updatedAt: Date };

describe('LabFileMigration', () => {
  let dir: string;
  let row: Row;
  let remote: Record<string, { status: number; body: string }>;
  let migration: LabFileMigration;
  const destroy = jest.fn();
  const privateUrl = jest.fn();
  const realFetch = global.fetch;

  const findMany = () =>
    Promise.resolve(
      row.resultFileUrl.includes('res.cloudinary.com') ? [{ ...row }] : [],
    );
  const updateMany = jest.fn(
    (query: { where: Partial<Row>; data: Partial<Row> }) => {
      if (query.where.resultFileUrl !== row.resultFileUrl) {
        return Promise.resolve({ count: 0 });
      }
      Object.assign(row, query.data);
      return Promise.resolve({ count: 1 });
    },
  );

  beforeEach(async () => {
    jest.clearAllMocks();
    destroy.mockResolvedValue({ result: 'ok' });
    dir = await mkdtemp(join(tmpdir(), 'lab-migration-'));
    row = {
      id: 'r1',
      resultFileUrl: `${PDF},${PNG}`,
      updatedAt: new Date('2026-01-01'),
    };
    remote = {
      [PDF]: { status: 200, body: '%PDF-1.4 a' },
      [PNG]: { status: 200, body: '\x89PNG\r\n\x1a\n b' },
    };
    global.fetch = jest.fn((url: string) => {
      const file = remote[url] ?? { status: 404, body: '' };
      return Promise.resolve(
        new Response(Buffer.from(file.body, 'latin1'), {
          status: file.status,
        }),
      );
    }) as never;

    const config = {
      get: (key: string) => (key === 'LAB_FILES_DIR' ? dir : 'clinic'),
    } as unknown as ConfigService;
    migration = new LabFileMigration(
      {
        labResult: { findMany, updateMany },
        visitServiceOrder: { findMany: () => Promise.resolve([]) },
      } as never,
      new LabFileStorage(config),
      config,
      {
        uploader: { destroy },
        utils: { private_download_url: privateUrl },
      } as never,
    );
  });

  afterEach(async () => {
    global.fetch = realFetch;
    await rm(dir, { recursive: true, force: true });
  });

  it('changes nothing when previewing', async () => {
    const report = await migration.preview();
    expect(report).toMatchObject({ results: 1, files: 2, failures: [] });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(await readdir(dir)).toEqual([]);
  });

  it('copies every file, keeps their order and the result date', async () => {
    const report = await migration.copy();

    expect(report).toMatchObject({ done: 2, failures: [] });
    const [first, second] = row.resultFileUrl.split(',');
    expect(first).toMatch(LOCAL);
    expect(first).toContain('.pdf');
    expect(second).toContain('.png');
    expect(row.updatedAt).toEqual(new Date('2026-01-01'));
    expect(destroy).not.toHaveBeenCalled();
  });

  it('keeps the old link of a file it could not copy, then finishes on a rerun', async () => {
    remote[PNG].status = 500;
    const first = await migration.copy();
    expect(first.done).toBe(1);
    expect(first.failures).toEqual([
      { url: PNG, reason: 'download failed: 500' },
    ]);
    expect(row.resultFileUrl.split(',')[1]).toBe(PNG);

    remote[PNG].status = 200;
    expect((await migration.copy()).failures).toEqual([]);
    expect(row.resultFileUrl).not.toContain('cloudinary');
  });

  it('refuses content that is not a lab file, such as an error page', async () => {
    remote[PDF].body = '<html>Not found</html>';
    const report = await migration.copy();
    expect(report.failures).toEqual([
      { url: PDF, reason: 'unknown file content' },
    ]);
    expect(row.resultFileUrl.split(',')[0]).toBe(PDF);
  });

  it('uses a signed link when the public one is blocked', async () => {
    remote[PDF].status = 401;
    remote['https://signed'] = { status: 200, body: '%PDF-1.4 a' };
    privateUrl.mockReturnValue('https://signed');

    expect((await migration.copy()).failures).toEqual([]);
    expect(privateUrl).toHaveBeenCalledWith(
      'smart-clinic/lab-results/a',
      'pdf',
      { resource_type: 'image', type: 'upload' },
    );
  });

  it('does not overwrite a result changed during the copy', async () => {
    updateMany.mockResolvedValueOnce({ count: 0 });
    const report = await migration.copy();
    expect(report.failures).toHaveLength(1);
    expect(row.resultFileUrl).toBe(`${PDF},${PNG}`);
  });

  it('deletes originals only after a good copy', async () => {
    expect(await migration.deleteRemote()).toMatchObject({ files: 0 });
    await migration.copy();

    expect(await migration.deleteRemote()).toMatchObject({
      done: 2,
      failures: [],
    });
    expect(destroy).toHaveBeenCalledWith('smart-clinic/lab-results/a', {
      resource_type: 'image',
      invalidate: true,
    });
  });

  it('keeps the original when the copy is damaged or the link is still used', async () => {
    await migration.copy();
    const [pdf] = row.resultFileUrl.split(',');
    await writeFile(join(dir, pdf.replace('/lab-files/', '')), 'damaged');
    row.resultFileUrl = PNG;

    const report = await migration.deleteRemote();
    expect(report.done).toBe(0);
    expect(report.failures).toHaveLength(2);
    expect(destroy).not.toHaveBeenCalled();
  });
});

describe('parseRemoteUrl', () => {
  it('keeps the extension of raw files only', () => {
    expect(
      parseRemoteUrl(
        `${BASE}/raw/upload/v1/smart-clinic/lab-results/c.docx`,
        'clinic',
      ),
    ).toEqual({
      resourceType: 'raw',
      publicId: 'smart-clinic/lab-results/c.docx',
    });
  });

  it.each([
    'https://res.cloudinary.com/other/image/upload/v1/smart-clinic/lab-results/a.pdf',
    'https://evil.test/clinic/image/upload/v1/smart-clinic/lab-results/a.pdf?res.cloudinary.com',
    `${BASE}/image/upload/v1/smart-clinic/avatars/a.png`,
    'res.cloudinary.com',
  ])('refuses %s', (url) => {
    expect(parseRemoteUrl(url, 'clinic')).toBeNull();
  });
});

describe('detectExtension', () => {
  it.each([
    ['\xff\xd8\xff\xe0', '.jpg'],
    ['RIFF\x00\x00\x00\x00WEBPVP8', '.webp'],
    ['PK\x03\x04 word/document.xml', '.docx'],
    ['PK\x03\x04 other.zip', null],
    ['', null],
  ])('%j is %s', (content, expected) => {
    expect(detectExtension(Buffer.from(content, 'latin1'))).toBe(expected);
  });
});
