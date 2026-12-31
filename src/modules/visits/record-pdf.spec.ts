import { execFileSync } from 'child_process';
import { generateKeyPairSync } from 'crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { makeCertificate } from 'src/common/crypto/certificate';
import {
  checkPdf,
  preparePdf,
  putSignature,
} from 'src/common/crypto/pdf-signature';
import { signDigest } from 'src/common/crypto/signed-data';
import { readPage, signablePdf } from './record-pdf';

const line = '<p><span class="label">Địa chỉ:</span> 12 Lê Lợi &amp; Huệ</p>';
const page = `<!doctype html><html><body>
<header>
<div><b>Phòng khám Thử</b><p>1 Lê Lợi</p></div>
<div><p>Số lượt khám <b>LK-1</b></p></div>
</header>
<h1>Đơn thuốc</h1>
<p class="note">Đơn này thay đơn cũ</p>
<div class="two">${line}</div>
<div class="vitals"><div><span class="label">Mạch</span><b>80 lần/phút</b></div><div><span class="label">Nhiệt độ</span><b>37 °C</b></div></div>
<h2>Thuốc</h2>
<ol class="medicines"><li><div><b>Paracetamol 500 mg</b><span>10 viên</span></div><p>Uống, 1 viên</p></li></ol>
<ul><li><b>Công thức máu.</b> bình thường</li></ul>
${line.repeat(80)}
<footer><div><b>Bác sĩ</b><div class="signature"><b>BS. Nguyễn Văn Thử</b><p>Số 1</p></div></div></footer>
</body></html>`;

const textOf = (blocks: { runs: { text: string }[] }[]) =>
  blocks.map(({ runs }) => runs.map(({ text }) => text).join(''));

describe('a record as a signed PDF', () => {
  it('reads every part of the page', () => {
    const { left, right, body, signature } = readPage(page);
    expect(textOf(left)).toEqual(['Phòng khám Thử', '1 Lê Lợi']);
    expect(textOf(right)).toEqual(['Số lượt khám LK-1']);
    expect(textOf(body).slice(0, 8)).toEqual([
      'Đơn thuốc',
      'Đơn này thay đơn cũ',
      'Địa chỉ: 12 Lê Lợi & Huệ',
      'Mạch 80 lần/phút     Nhiệt độ 37 °C     ',
      'Thuốc',
      '1. Paracetamol 500 mg    10 viên',
      'Uống, 1 viên',
      '- Công thức máu. bình thường',
    ]);
    expect(textOf(signature)).toEqual(['Bác sĩ', 'BS. Nguyễn Văn Thử', 'Số 1']);
  });

  it('can be signed, and shows when one letter was changed', async () => {
    const pdf = await signablePdf(page, {
      title: 'Đơn thuốc',
      signer: { name: 'BS. Nguyễn Văn Thử', reason: 'Đơn thuốc' },
      signedAt: new Date(),
      remarks: ['Chữ ký mô phỏng'],
      footer: (number, total) => `Trang ${number}/${total}`,
    });
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const certificate = makeCertificate({
      name: 'BS. Nguyễn Văn Thử',
      organization: 'Test',
      publicKey,
      ownKey: privateKey,
      use: 'SIGNATURE',
      days: 2,
    });
    const prepared = preparePdf(pdf);
    const signed = putSignature(
      prepared,
      signDigest({
        signer: { key: privateKey, certificate },
        digest: prepared.digest,
      }),
    );

    expect(checkPdf(pdf)).toBeNull();
    expect(checkPdf(signed)).toMatchObject({
      isIntact: true,
      signerName: 'BS. Nguyễn Văn Thử',
    });
    const changed = Buffer.from(signed);
    // In the last quarter: the signature itself is near the start
    changed[Math.floor(signed.length * 0.8)] ^= 1;
    expect(checkPdf(changed)?.isIntact).toBe(false);
    const longer = Buffer.concat([signed, Buffer.from('\n% more')]);
    expect(checkPdf(longer)?.isIntact).toBe(false);

    if (process.env.KEEP_PDF) writeFileSync(process.env.KEEP_PDF, signed);
    // Another program that reads PDF signatures, where there is one
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    try {
      writeFileSync(join(dir, 'signed.pdf'), signed);
      const report = execFileSync('pdfsig', [
        '-nocert',
        join(dir, 'signed.pdf'),
      ]).toString();
      expect(report).toContain('Signature is Valid');
      expect(report).toContain('Total document signed');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
