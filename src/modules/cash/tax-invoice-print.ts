import type { Prisma } from '@prisma/client';
import type { Locale } from 'src/common/i18n/locale';
import { moneyInWords } from 'src/common/i18n/messages/money-in-words';
import {
  formatDate,
  formatMoney,
  MessageKey,
  translate,
} from 'src/common/i18n/translate';
import { html as text } from 'src/common/utils/html.util';
import type { PrintedClinic } from 'src/modules/visits/receipt-print';

export type PrintedTaxInvoice = Prisma.TaxInvoiceGetPayload<{
  include: { lines: true; original: { select: { number: true } } };
}> & { visitCode?: string };

/**
 * The electronic invoice to read and to print. `isSample`: the provider is a
 * simulator, so the page says that it is not valid.
 */
export function taxInvoiceHtml(
  invoice: PrintedTaxInvoice,
  clinic: PrintedClinic,
  locale: Locale,
  isSample: boolean,
): string {
  const t = (key: MessageKey) => text(translate(locale, key));
  const money = (amount: number) => text(formatMoney(locale, amount));
  const fact = (label: MessageKey, value: unknown) =>
    value ? `<dt>${t(label)}</dt><dd>${text(value)}</dd>` : '';
  const lines = invoice.lines
    .map(
      (line, i) =>
        `<tr><td>${i + 1}</td><td>${text(line.name)}</td><td>${line.quantity}</td><td>${money(line.amount)}</td></tr>`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${text(invoice.number)}</title>
<style>
@page { size: A4; margin: 18mm }
* { box-sizing: border-box }
body { max-width: 720px; margin: 0 auto; padding: 24px; font: 14px/1.5 Arial, sans-serif; color: #000; background: #fff }
h1 { margin: 24px 0 0; font-size: 20px; text-align: center }
p { margin: 0 }
.mid { text-align: center }
.note { margin: 16px 0; padding: 10px 12px; border: 1px solid #000 }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 16px 0 }
dd { margin: 0 }
table { width: 100%; border-collapse: collapse }
th, td { padding: 6px 8px; border: 1px solid #000; text-align: left }
th:nth-child(n + 3), td:nth-child(n + 3) { text-align: right; white-space: nowrap }
tfoot td { font-weight: 700 }
@media print { body { padding: 0 } }
</style>
</head>
<body>
<p><b>${text(clinic.name)}</b></p>
<p>${text(clinic.address)}</p>
<p>${text(clinic.phone)}</p>
${clinic.taxId ? `<p>${t('taxInvoice.taxCode')}: ${text(clinic.taxId)}</p>` : ''}
<h1>${t(`taxInvoice.kinds.${invoice.kind}`)}</h1>
<p class="mid">${text(invoice.number)}</p>
<p class="mid">${text(formatDate(locale, invoice.day))}</p>
${isSample ? `<p class="note"><b>${t('taxInvoice.sample')}</b></p>` : ''}
${invoice.status === 'WAITING' ? `<p class="note">${t('taxInvoice.waiting')}</p>` : ''}
<dl>
${fact('taxInvoice.official', invoice.officialNumber)}
${fact('taxInvoice.authority', invoice.authorityCode)}
${fact('taxInvoice.lookup', invoice.lookupCode)}
${fact('taxInvoice.buyer', invoice.buyerName)}
${fact('taxInvoice.taxCode', invoice.buyerTaxCode)}
${fact('taxInvoice.address', invoice.buyerAddress)}
${fact('receipt.visit', invoice.visitCode)}
${fact('taxInvoice.original', invoice.original?.number)}
${fact('taxInvoice.reason', invoice.reason)}
</dl>
<table>
<thead><tr><th>${t('taxInvoice.number')}</th><th>${t('taxInvoice.name')}</th><th>${t('taxInvoice.quantity')}</th><th>${t('taxInvoice.amount')}</th></tr></thead>
<tbody>
${lines}
</tbody>
<tfoot><tr><td colspan="3">${t('taxInvoice.total')}</td><td>${money(invoice.amount)}</td></tr></tfoot>
</table>
<p style="margin-top:12px">${t('receipt.inWords')}: ${text(moneyInWords(locale, Math.abs(invoice.amount)))}</p>
</body>
</html>`;
}
