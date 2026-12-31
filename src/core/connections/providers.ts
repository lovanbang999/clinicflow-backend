/**
 * What the clinic needs from other systems. Each has a simulator; a real one is
 * a class that does the same, added to the list in connections.module.ts.
 */
interface Provider {
  /** The interface says "simulated" while this is false. */
  readonly isReal: boolean;
}

export interface SentBack {
  /** The number the other side knows it by. */
  externalRef?: string;
  /** Its own words. */
  answer?: string;
}

// ── National prescription system, decision 808/QD-BYT ────────────────────

export interface NationalPrescription {
  loai_don_thuoc: 'c' | 'n' | 'h' | 'y';
  ma_don_thuoc: string;
  ho_ten_benh_nhan: string;
  ma_dinh_danh_cong_dan?: string;
  /** dd/mm/yyyy */
  ngay_sinh_benh_nhan: string;
  can_nang?: number;
  /** 1 not known, 2 male, 3 female */
  gioi_tinh: 1 | 2 | 3;
  thong_tin_nguoi_giam_ho?: string;
  dia_chi: string;
  chan_doan: {
    ma_chan_doan: string;
    ten_chan_doan: string;
    ket_luan: string;
  }[];
  luu_y?: string;
  hinh_thuc_dieu_tri: string;
  thong_tin_don_thuoc: {
    ma_thuoc: string;
    biet_duoc: string;
    ten_thuoc: string;
    don_vi_tinh: string;
    so_luong: number;
    cach_dung: string;
  }[];
  loi_dan: string;
  so_dien_thoai_nguoi_kham_benh?: string;
  ngay_tai_kham?: string;
  /** yyyy-mm-dd hh:mm:ss */
  ngay_gio_ke_don: string;
}

export interface PrescriptionGateway extends Provider {
  /** The same code twice is one prescription. */
  send(
    doctorCode: string,
    prescription: NationalPrescription,
  ): Promise<SentBack>;
}
export const I_PRESCRIPTION_GATEWAY = Symbol('I_PRESCRIPTION_GATEWAY');

// ── Electronic signature ─────────────────────────────────────────────────

export interface SignatureProvider extends Provider {
  /** Gets the SHA-256 and never the document: it stays in the clinic. */
  sign(
    signer: { id: string; name: string; organization: string },
    digest: Buffer,
  ): Promise<Buffer>;
}
export const I_SIGNATURE_PROVIDER = Symbol('I_SIGNATURE_PROVIDER');

// ── Electronic invoices ──────────────────────────────────────────────────

export interface OutgoingInvoice {
  /** Number of the clinic. The same one twice is one invoice. */
  number: string;
  kind: 'SINGLE' | 'DAILY' | 'REPLACEMENT' | 'ADJUSTMENT';
  day: string;
  /** Number the provider gave the invoice that this one corrects. */
  original?: string;
  reason?: string;
  seller: { name: string; taxCode: string; address: string };
  buyer: { name: string; taxCode: string; address: string; email: string };
  lines: { name: string; quantity: number; amount: number }[];
  amount: number;
}

export interface IssuedInvoice {
  officialNumber: string;
  /** Given by the tax authority. */
  authorityCode: string;
  /** With it the buyer finds the invoice at the provider. */
  lookupCode: string;
  issuedAt: string;
}

export interface InvoiceProvider extends Provider {
  issue(invoice: OutgoingInvoice): Promise<IssuedInvoice>;
  /** The XML file: this one is the invoice, a printed page is a copy. */
  file(lookupCode: string): Promise<string>;
}
export const I_INVOICE_PROVIDER = Symbol('I_INVOICE_PROVIDER');

// ── QR payments ──────────────────────────────────────────────────────────

export interface PaymentProvider extends Provider {
  create(payment: {
    code: string;
    amount: number;
    expiresAt: Date;
  }): Promise<{ providerRef: string; qrText: string }>;
  /** Shared with the provider: it signs every notice about money. */
  readonly secret: string;
  /** Only a simulator can: as if the patient had paid. */
  simulate?(code: string, amount?: number): Promise<void>;
}
export const I_PAYMENT_PROVIDER = Symbol('I_PAYMENT_PROVIDER');
