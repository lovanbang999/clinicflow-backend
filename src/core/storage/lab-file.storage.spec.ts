import { ConfigService } from '@nestjs/config';
import { mkdtemp, readdir, rm, stat, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { LabFileStorage } from './lab-file.storage';

describe('LabFileStorage', () => {
  let root: string;
  let storage: LabFileStorage;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lab-files-'));
    storage = new LabFileStorage({
      get: () => join(root, 'files'),
    } as unknown as ConfigService);
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it('saves under a random name and reads the same content back', async () => {
    const name = await storage.save(Buffer.from('result'), '.pdf');

    expect(name).toMatch(/^[0-9a-f]{32}\.pdf$/);
    expect(await storage.read(name)).toEqual(Buffer.from('result'));
    expect(storage.contentType(name)).toBe('application/pdf');
    expect((await stat(join(root, 'files', name))).mode & 0o777).toBe(0o600);
  });

  it('refuses an extension that is not allowed', async () => {
    await expect(storage.save(Buffer.from('x'), '.html')).rejects.toThrow();
    await expect(readdir(join(root, 'files'))).rejects.toThrow();
  });

  it('returns null for a missing file', async () => {
    expect(await storage.read(`${'a'.repeat(32)}.pdf`)).toBeNull();
  });

  it.each(['../secret.pdf', '..%2Fsecret.pdf', 'secret.pdf', ''])(
    'never reads outside its folder: %s',
    async (name) => {
      await writeFile(join(root, 'secret.pdf'), 'secret');
      expect(await storage.read(name)).toBeNull();
    },
  );
});
