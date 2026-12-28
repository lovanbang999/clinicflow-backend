const DEFAULT_BRAND_NAME = 'Seedwell Clinic';

/**
 * Display name for emails and messages. Invoices, prescriptions and medical
 * records use the clinic profile instead: the legal name can differ.
 */
export function getBrandName(): string {
  return process.env.BRAND_NAME?.trim() || DEFAULT_BRAND_NAME;
}
