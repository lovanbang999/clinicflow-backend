import { PrintedReceipt, receiptHtml } from './receipt-print';

const receipt = {
  number: 'PT270104-0001',
  kind: 'PAYMENT',
  method: 'CASH',
  amount: 450000,
  createdAt: new Date('2027-01-04T03:00:00Z'),
  createdBy: { id: 'u-1', fullName: 'Lê Thu' },
  visit: {
    code: 'V270104-0001',
    patientProfile: { fullName: '<b>Khang</b>', patientCode: 'P-1' },
  },
  lines: [
    { name: 'Phí khám', quantity: 1, listPrice: 300000, discount: 0 },
    { name: 'Tiêm', quantity: 2, listPrice: 200000, discount: 50000 },
  ],
} as unknown as PrintedReceipt;

describe('receiptHtml', () => {
  it('fits the 80 mm printer and shows price, discount and total', () => {
    const html = receiptHtml(receipt, { name: 'Seedwell Clinic' }, 'vi');
    expect(html).toContain('size: 80mm auto');
    expect(html).toContain('PHIẾU THU');
    expect(html).toContain('Tiêm x 2');
    expect(html).toMatch(/300[.]000/);
    expect(html).toMatch(/-50[.]000/);
    expect(html).toMatch(/450[.]000/);
  });

  it('speaks the language of the screen, and knows a refund', () => {
    const refund = { ...receipt, kind: 'REFUND' as const };
    expect(receiptHtml(refund, {}, 'en')).toContain('REFUND RECEIPT');
  });

  it('prints names as text, never as HTML', () => {
    const html = receiptHtml(receipt, { name: '<script>' }, 'vi');
    expect(html).toContain('&lt;b&gt;Khang&lt;/b&gt;');
    expect(html).not.toContain('<script>');
  });
});
