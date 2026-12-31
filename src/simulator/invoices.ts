import { createHash, randomBytes } from 'crypto';
import { digits, refuse, State } from './state';

interface Invoice {
  number?: string;
  kind?: string;
  day?: string;
  original?: string;
  reason?: string;
  seller?: { name: string; taxCode: string; address: string };
  buyer?: { name: string; taxCode: string; address: string; email: string };
  lines?: { name: string; quantity: number; amount: number }[];
  amount?: number;
}

const xml = (value: unknown) =>
  String((value as string | number | undefined) ?? '').replace(
    /[&<>"']/g,
    (c) => `&#${c.charCodeAt(0)};`,
  );

/** The parts of a Vietnamese invoice file, marked as a sample from the first line. */
function fileOf(invoice: Invoice, official: Record<string, string>): string {
  const element = (name: string, value: unknown) =>
    `<${name}>${xml(value)}</${name}>`;
  const lines = invoice
    .lines!.map(
      (line, i) =>
        `<HHDVu>${element('STT', i + 1)}${element('THHDVu', line.name)}${element('SLuong', line.quantity)}${element('ThTien', line.amount)}</HHDVu>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- HÓA ĐƠN MẪU, KHÔNG CÓ GIÁ TRỊ KÊ KHAI THUẾ. SAMPLE INVOICE, NOT VALID FOR TAX. -->
<HDon mau="true"><DLHDon><TTChung>${element('SHDon', official.officialNumber)}${element('MCCQT', official.authorityCode)}${element('NLap', invoice.day)}${element('TCHDon', invoice.kind)}${element('SHDCLQuan', invoice.original)}${element('LDo', invoice.reason)}</TTChung><NDHDon><NBan>${element('Ten', invoice.seller?.name)}${element('MST', invoice.seller?.taxCode)}${element('DChi', invoice.seller?.address)}</NBan><NMua>${element('Ten', invoice.buyer?.name)}${element('MST', invoice.buyer?.taxCode)}${element('DChi', invoice.buyer?.address)}</NMua><DSHHDVu>${lines}</DSHHDVu>${element('TToan', invoice.amount)}</NDHDon></DLHDon></HDon>
`;
}

/** Stands for a company that gives out electronic invoices. */
export function issueInvoice(state: State, invoice: Invoice): object {
  const { number, lines = [], amount, original, kind } = invoice;
  if (!number || !lines.length) return refuse('Hóa đơn thiếu số hoặc dòng nào');
  if (lines.reduce((sum, line) => sum + line.amount, 0) !== amount) {
    refuse('Tổng tiền không khớp với các dòng');
  }
  const asked = createHash('sha256')
    .update(JSON.stringify(invoice))
    .digest('hex');
  const before = state.invoices[number];
  if (before && before.asked !== asked) {
    refuse('Số hóa đơn của phòng khám đã được dùng');
  }
  const corrects = kind === 'REPLACEMENT' || kind === 'ADJUSTMENT';
  const known = Object.values(state.invoices).some(
    (one) => one.officialNumber === original,
  );
  if (corrects && !known) refuse('Không tìm thấy hóa đơn gốc');
  if (!before) {
    const official = {
      officialNumber: `1C27TSM-${String(Object.keys(state.invoices).length + 1).padStart(8, '0')}`,
      authorityCode: `M1-27-SAMPL-${digits(11)}`,
      lookupCode: randomBytes(6).toString('hex').toUpperCase(),
    };
    state.invoices[number] = {
      ...official,
      number,
      asked,
      issuedAt: new Date().toISOString(),
      xml: fileOf(invoice, official),
    };
  }
  const { officialNumber, authorityCode, lookupCode, issuedAt } =
    state.invoices[number];
  return { officialNumber, authorityCode, lookupCode, issuedAt };
}

export function invoiceFile(state: State, lookupCode: string): object {
  const invoice = Object.values(state.invoices).find(
    (one) => one.lookupCode === lookupCode,
  );
  return invoice ? { xml: invoice.xml } : refuse('Không có hóa đơn này', 404);
}
