import { Worksheet, Workbook } from 'exceljs';
import type { Locale } from 'src/common/i18n/locale';
import { formatDate, translate } from 'src/common/i18n/translate';
import type { Messages } from 'src/common/i18n/messages';
import type { Report } from './report';

type Word = keyof Messages['report'];
type Cell = string | number | null;

const MONEY = '#,##0';

/** One sheet per table of the screen, each with the same total at the bottom. */
export async function reportFile(report: Report, locale: Locale) {
  const word = (key: Word) => translate(locale, `report.${key}`);
  const workbook = new Workbook();
  const period = `${formatDate(locale, report.from)} - ${formatDate(locale, report.to)}`;
  const { total } = report;

  const sheet = (
    title: Word,
    headings: Word[],
    rows: Cell[][],
    sum: Cell[],
  ) => {
    const page: Worksheet = workbook.addWorksheet(word(title));
    page.addRow([word(title)]).font = { bold: true, size: 14 };
    page.addRow([period]);
    page.addRow([word('basis')]);
    page.addRow([]);
    page.addRow(headings.map(word)).font = { bold: true };
    for (const row of rows) page.addRow(row);
    page.addRow([word('total'), ...sum]).font = { bold: true };
    page.columns.forEach((column, i) => {
      column.width = i === 0 ? 34 : 18;
      if (i > 0) column.numFmt = MONEY;
    });
  };

  const SUMS = [
    'visits',
    'consultation',
    'services',
    'medicine',
    'other',
    'discount',
    'refunded',
    'net',
  ] as const;
  const sums = (row: Record<(typeof SUMS)[number], number>) =>
    SUMS.map((key) => row[key]);

  sheet(
    'byDay',
    ['day', ...SUMS],
    report.days.map((row) => [formatDate(locale, row.key), ...sums(row)]),
    sums(total),
  );
  sheet(
    'byMonth',
    ['month', ...SUMS],
    report.months.map((row) => [
      row.key.split('-').reverse().join('/'),
      ...sums(row),
    ]),
    sums(total),
  );
  sheet(
    'byDoctor',
    ['doctor', 'visits', 'consultation', 'ordered', 'net'],
    report.doctors.map((row) => [
      row.doctorName ??
        word(row.without === 'MEDICINE' ? 'medicineRow' : 'otherRow'),
      row.without ? null : row.visits,
      row.consultation,
      row.services,
      row.net,
    ]),
    [null, total.consultation, total.services, total.net],
  );
  sheet(
    'byService',
    ['service', 'count', 'discount', 'net'],
    report.services.map((row) => [
      row.serviceName ??
        word(
          (
            {
              CONSULTATION: 'consultation',
              MEDICINE: 'medicine',
              OTHER: 'other',
              SERVICE: 'services',
              PROCEDURE: 'services',
            } as const
          )[row.kind],
        ),
      row.count,
      row.discount,
      row.net,
    ]),
    [
      report.services.reduce((sum, row) => sum + row.count, 0),
      total.discount,
      total.net,
    ],
  );
  sheet(
    'byMethod',
    ['method', 'receipts', 'net'],
    report.methods.map((row) => [
      translate(locale, `receipt.methods.${row.method}`),
      row.count,
      row.net,
    ]),
    [report.methods.reduce((sum, row) => sum + row.count, 0), total.net],
  );
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
