/** A Vietnamese mobile number as 0xxxxxxxxx, or null: 84 912 345 678 and 0912.345.678 are the same. */
export function toPhone(text: string): string | null {
  const digits = text.replace(/\D/g, '').replace(/^84(?=\d{9}$)/, '0');
  return /^0[35789]\d{8}$/.test(digits) ? digits : null;
}

/** For the screen that asks for the code: 09** *** 678. */
export const maskPhone = (phone: string): string =>
  `${phone.slice(0, 2)}** *** ${phone.slice(-3)}`;
