import {
  formatDateTime,
  formatMoney,
  translate,
} from 'src/common/i18n/translate';
import type { Locale } from 'src/common/i18n/locale';
import { html as text } from 'src/common/utils/html.util';
import { moneyInWords } from 'src/common/i18n/messages/money-in-words';
import type { VisitReader } from 'src/core/visits/visit-reader';

export type PrintedReceipt = NonNullable<
  Awaited<ReturnType<VisitReader['receipt']>>
>;

export interface PrintedClinic {
  name?: unknown;
  address?: unknown;
  phone?: unknown;
  taxId?: unknown;
}

/** A receipt for the 80 mm printer at the cash desk: a page with nothing outside it. */
export function receiptHtml(
  receipt: PrintedReceipt,
  clinic: PrintedClinic,
  locale: Locale,
): string {
  const t = (key: Parameters<typeof translate>[1]) =>
    text(translate(locale, key));
  const money = (amount: number) => text(formatMoney(locale, amount));
  const isRefund = receipt.kind === 'REFUND';
  const { patientProfile: patient } = receipt.visit;
  const row = (label: string, value: string, className = '') =>
    `<div class="row ${className}"><span>${label}</span><span>${value}</span></div>`;
  const copies = receipt._count.prints;
  const reprint = copies
    ? `<p class="copy">${text(
        translate(locale, 'receipt.reprint', { number: copies }),
      )}</p>`
    : '';
  const change =
    receipt.cashGiven === null
      ? ''
      : row(t('receipt.cashGiven'), money(receipt.cashGiven)) +
        row(t('receipt.change'), money(receipt.cashGiven - receipt.amount));
  const original = receipt.originalNumbers.length
    ? row(t('receipt.original'), text(receipt.originalNumbers.join(', ')))
    : '';

  const lines = receipt.lines.map((line) => {
    const count = line.quantity > 1 ? ` x ${line.quantity}` : '';
    const discount = line.discount
      ? row(t('receipt.discount'), `-${money(line.discount)}`, 'small')
      : '';
    return row(text(line.name) + count, money(line.listPrice)) + discount;
  });

  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<title>${text(receipt.number)}</title>
<style>
@page { size: 80mm auto; margin: 0 }
* { box-sizing: border-box }
body { width: 80mm; margin: 0; padding: 4mm; font: 12px/1.45 Arial, sans-serif; color: #000 }
h1 { margin: 0; font-size: 14px; text-align: center }
h2 { margin: 3mm 0 0; font-size: 15px; text-align: center }
p { margin: 0; text-align: center }
section { margin-top: 3mm; padding-top: 2mm; border-top: 1px dashed #000 }
.row { display: flex; justify-content: space-between; gap: 3mm }
.row span:last-child { text-align: right; white-space: nowrap }
.small { font-size: 11px }
.total { font-size: 14px; font-weight: 700 }
.copy { margin-top: 1mm; font-weight: 700 }
.sign { padding-bottom: 18mm }
</style>
</head>
<body>
<h1>${text(clinic.name)}</h1>
<p>${text(clinic.address)}</p>
<p>${text(clinic.phone)}</p>
<h2>${t(isRefund ? 'receipt.refundTitle' : 'receipt.title')}</h2>
<p>${text(receipt.number)}</p>
${reprint}
<section>
${original}
${row(t('receipt.time'), text(formatDateTime(locale, receipt.createdAt)))}
${row(t('receipt.patient'), text(patient.fullName))}
${row(t('receipt.patientCode'), text(patient.patientCode))}
${row(t('receipt.visit'), text(receipt.visit.code))}
</section>
<section>
${lines.join('\n')}
</section>
<section>
${row(t(isRefund ? 'receipt.refunded' : 'receipt.total'), money(receipt.amount), 'total')}
<p class="small">${t('receipt.inWords')}: ${text(moneyInWords(locale, receipt.amount))}</p>
${row(t('receipt.method'), t(`receipt.methods.${receipt.method}`))}
${change}
${row(t('receipt.cashier'), text(receipt.createdBy.fullName))}
</section>
${isRefund ? `<section class="sign"><p>${t('receipt.signature')}</p></section>` : ''}
<section>
<p>${t('receipt.notInvoice')}</p>
</section>
</body>
</html>`;
}
