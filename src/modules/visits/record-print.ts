import type { Locale } from 'src/common/i18n/locale';
import {
  formatDate,
  formatDateTime,
  MessageKey,
  MessageParams,
  translate,
} from 'src/common/i18n/translate';
import { html as text } from 'src/common/utils/html.util';
import type { VisitReader } from 'src/core/visits/visit-reader';
import type { PrintedClinic } from './receipt-print';

export type PrintedVisit = NonNullable<
  Awaited<ReturnType<VisitReader['detail']>>
>;
type PatientRecord = NonNullable<PrintedVisit['medicalRecord']>;
type Prescription = NonNullable<PatientRecord['prescription']>;
type Order = PrintedVisit['orders'][number];

export const DOCUMENT_KINDS = [
  'RECORD',
  'PRESCRIPTION',
  'SUMMARY',
  'TRANSFER',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface Signer {
  fullName: string;
  licenseNumber: string | null;
}

export interface PrintedDocument {
  /** An addendum is only made to be signed: on paper it is part of the record. */
  kind: DocumentKind | 'ADDENDUM';
  visit: PrintedVisit;
  record: PatientRecord;
  clinic: PrintedClinic;
  /** Names and licences of the doctors, by id. */
  signers: Map<string, Signer>;
  /** An older version of the prescription. Empty: the one in use. */
  prescriptionId?: string;
  addendumId?: string;
}

interface Diagnosis {
  code: string;
  name: string;
}
interface TransferLetter {
  condition?: string;
  treatment?: string;
  plan?: string;
  transport?: string;
  emergency?: boolean;
  companion?: string;
  contact?: string;
}

const CHILD_MONTHS = 72;

const STYLE = `
@page { size: A4; margin: 14mm }
* { box-sizing: border-box }
body { max-width: 182mm; margin: 0 auto; font: 12.5px/1.55 Arial, sans-serif; color: #09090b }
header { display: flex; justify-content: space-between; gap: 8mm; padding-bottom: 4mm; border-bottom: 1px solid #d4d4d8 }
header p { color: #52525b }
header p b, .label + b { color: #09090b }
header div + div { text-align: right; white-space: nowrap }
h1 { margin: 6mm 0 4mm; font-size: 19px; text-align: center; text-transform: uppercase }
h2 { margin: 4mm 0 1mm; font-size: 13.5px; break-after: avoid }
p, ul, ol { margin: 0 }
.label { color: #52525b }
.empty { color: #71717a; font-style: italic }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8mm }
.wide { grid-column: 1 / -1 }
.vitals { display: grid; grid-template-columns: repeat(5, 1fr); margin: 2mm 0; border: 1px solid #d4d4d8; break-inside: avoid }
.vitals div { padding: 1.5mm 3mm }
.vitals div + div { border-left: 1px solid #d4d4d8 }
.vitals b { display: block }
ul, ol { padding-left: 6mm }
.medicines li { padding: 1.5mm 0; break-inside: avoid }
.medicines li + li { border-top: 1px solid #d4d4d8 }
.medicines div { display: flex; justify-content: space-between; gap: 6mm }
.note { margin-bottom: 3mm; padding: 2.5mm 3mm; border: 1px solid #09090b }
.part { padding: 2mm 0; break-inside: avoid }
.part + .part { border-top: 1px solid #d4d4d8 }
footer { display: flex; justify-content: flex-end; margin-top: 7mm; text-align: center; break-inside: avoid }
footer > div { min-width: 70mm }
.signature { margin-top: 3mm; padding: 2.5mm 4mm; border: 1px solid #047857; color: #047857; text-align: left }
.unsigned { border: 1px dashed #b45309; color: #b45309; text-align: center }
.commitment { min-height: 30mm; break-inside: avoid }
`;

export function ageInMonths(born: Date, on: Date): number {
  const months =
    (on.getUTCFullYear() - born.getUTCFullYear()) * 12 +
    on.getUTCMonth() -
    born.getUTCMonth();
  return on.getUTCDate() < born.getUTCDate() ? months - 1 : months;
}

function codedWords(
  locale: Locale,
  group: string,
  code: string | null | undefined,
): string {
  if (!code) return '';
  const key = `${group}.${code}`;
  const words = translate(locale, key as MessageKey);
  return words === key ? code : words;
}

/** "By mouth, 1 each time, twice a day, after a meal, for 5 days." */
export function howToTake(
  item: Pick<
    Prescription['items'][number],
    | 'routeCode'
    | 'dosage'
    | 'frequency'
    | 'frequencyCode'
    | 'timingCode'
    | 'durationDays'
    | 'instructions'
  >,
  locale: Locale,
): string {
  const how = [
    codedWords(locale, 'document.routes', item.routeCode),
    translate(locale, 'document.dose', { dose: item.dosage }),
    item.frequencyCode
      ? codedWords(locale, 'document.frequencies', item.frequencyCode)
      : item.frequency,
    codedWords(locale, 'document.timings', item.timingCode),
    item.durationDays &&
      translate(locale, 'document.days', { number: item.durationDays }),
  ].filter(Boolean);
  return how.join(', ') + (item.instructions ? `. ${item.instructions}` : '');
}

/**
 * The papers a patient takes home, on the form the ministry gives
 * (15/BV-01 and the prescription of circular 26/2025). A page of real text:
 * the browser prints it or saves it as a PDF.
 */
export function documentHtml(doc: PrintedDocument, locale: Locale): string {
  return new DocumentPage(doc, locale).render();
}

class DocumentPage {
  private readonly visit: PrintedVisit;
  private readonly record: PatientRecord;

  constructor(
    private readonly doc: PrintedDocument,
    private readonly locale: Locale,
  ) {
    this.visit = doc.visit;
    this.record = doc.record;
  }

  render(): string {
    const { kind, clinic } = this.doc;
    const rx = this.prescription();
    const titleKind =
      kind === 'PRESCRIPTION' && rx?.replacesId ? 'REPLACEMENT' : kind;
    const body = {
      RECORD: () => this.recordBody(),
      PRESCRIPTION: () => this.prescriptionBody(rx),
      SUMMARY: () => this.summaryBody(),
      TRANSFER: () => this.transferBody(),
      ADDENDUM: () => this.addendumBody(),
    }[kind]();
    const title = this.t(`document.titles.${titleKind}`);
    return `<!doctype html>
<html lang="${this.locale}">
<head>
<meta charset="utf-8">
<title>${title} ${text(this.visit.code)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<div><b>${text(clinic.name)}</b><p>${text(clinic.address)}</p><p>${this.t('document.phoneNumber')} ${text(clinic.phone)}</p></div>
<div>${this.numbers(kind, rx)}</div>
</header>
<h1>${title}</h1>
${body}
</body>
</html>`;
  }

  // ── The papers ────────────────────────────────────────────────────

  private recordBody(): string {
    const { record: r, visit: v } = this;
    const organs = Object.entries(
      (r.organExam ?? {}) as Record<string, string>,
    ).filter(([, found]) => found.trim());
    return `
${this.part('person')}
<div class="two">${this.personLines()}${this.line('document.arrivedAt', formatDateTime(this.locale, v.arrivedAt))}</div>
${this.part('reason')}<p>${this.orEmpty(r.chiefComplaint)}</p>
${this.part('history')}
${this.line('document.illness', r.illnessHistory)}
${this.line('document.ownHistory', r.medicalHistory)}
${this.line('document.allergies', this.allergies())}
${this.line('document.familyHistory', r.familyHistory ?? v.patientProfile.familyHistory)}
${this.part('exam')}
${this.line('document.general', r.clinicalFindings)}
${this.vitalsTable()}
${organs.map(([organ, found]) => this.line(`document.organs.${organ}` as MessageKey, found)).join('')}
${this.testResults()}
${this.notDone()}
${this.line('document.firstDiagnosis', r.preliminaryDiagnosis)}
${this.procedures()}
${this.specialties()}
${this.part('summary')}
${this.line('document.mainDiagnosis', this.mainDiagnosis())}
${this.line('document.otherDiagnoses', this.otherDiagnoses() || this.word('document.none'))}
${this.line('document.treatment', r.treatmentPlan || this.medicineNames() || this.word('document.noMedicine'))}
${this.line('document.outcome', this.outcome())}
${this.line('document.nextSteps', this.nextSteps())}
${this.addenda()}
${this.signature('document.doctor', r.signedById, r.signedAt)}`;
  }

  private prescriptionBody(rx: Prescription | null): string {
    const { record: r } = this;
    if (!rx) return `<p>${this.t('document.noMedicine')}</p>`;
    const versions = [
      ...r.allPrescriptions,
      ...(r.prescription ? [r.prescription] : []),
    ];
    const older = versions.find((p) => p.id === rx.replacesId);
    const newer = versions.find((p) => p.replacesId === rx.id);
    const note = newer
      ? this.t('document.replaced', { code: newer.code })
      : older &&
        this.t('document.replaces', {
          code: older.code,
          reason: rx.replaceReason,
        });
    const weight = rx.weightKg ?? r.weightKg;
    return `
${note ? `<p class="note">${note}</p>` : ''}
<div class="two">
${this.personLines(true)}
${this.line('document.vitals.weight', weight && `${this.number(weight)} kg`)}
${rx.accompaniedBy ? this.line('document.accompaniedBy', rx.accompaniedBy) : ''}
${this.line('document.parts.diagnosis', this.allDiagnoses(), true)}
</div>
${this.part('medicines')}
${this.medicines(rx)}
<p>${this.t('document.medicineCount', { number: rx.items.length })}</p>
${this.part('advice')}
<p>${text(r.advice || this.word('document.followOrder'))} ${this.followUp()}</p>
<p>${this.t('document.warning')}</p>
<p>${this.t('document.bringAgain')}</p>
${this.signature('document.prescriber', rx.signedById, rx.signedAt)}`;
  }

  private summaryBody(): string {
    const { record: r } = this;
    return `
<div class="two">${this.personLines(true)}${this.line('document.arrivedAt', formatDateTime(this.locale, this.visit.arrivedAt))}</div>
${this.part('course')}
${this.paragraph(r.chiefComplaint, r.illnessHistory)}
${this.paragraph(r.clinicalFindings, ...this.organTexts())}
${this.part('results')}
${this.testResults()}
${this.specialties()}
${this.part('diagnosis')}
${this.line('document.mainDiagnosis', this.mainDiagnosis())}
${this.line('document.otherDiagnoses', this.otherDiagnoses() || this.word('document.none'))}
${this.part('treatment')}
${this.procedures()}
${r.prescription ? this.medicines(r.prescription) : `<p>${this.t('document.noMedicine')}</p>`}
${this.line('document.outcome', this.outcome())}
${this.line('document.nextSteps', this.nextSteps())}
${this.addenda()}
${this.signature('document.doctor', r.signedById, r.signedAt)}`;
  }

  /** A paper of its own, so it says which record it belongs to. */
  private addendumBody(): string {
    const { record: r, doc } = this;
    const added = r.addenda.find(({ id }) => id === doc.addendumId)!;
    return `
<div class="two">${this.personLines(true)}</div>
${this.line('document.addedTo', this.visit.code)}
${this.line('document.recordSignedAt', r.signedAt && formatDateTime(this.locale, r.signedAt))}
${this.line('document.mainDiagnosis', this.mainDiagnosis())}
${this.part('addendumReason')}<p>${text(added.reason)}</p>
${this.part('addendumContent')}<p>${text(added.content)}</p>
${this.signature('document.doctor', added.signedById, added.signedAt)}`;
  }

  /** Read by another hospital: no abbreviations (circular 32/2023). */
  private transferBody(): string {
    const { record: r, visit: v, doc } = this;
    const letter = (r.transferLetter ?? {}) as TransferLetter;
    const signs = [
      r.chiefComplaint,
      r.illnessHistory,
      r.clinicalFindings,
      ...this.organTexts(),
    ];
    const { name } = doc.clinic;
    const clinicName = typeof name === 'string' ? name : '';
    return `
${letter.emergency ? `<p class="note"><b>${this.t('document.emergency')}</b></p>` : ''}
${this.line('document.dear', r.transferTo)}
<p>${this.t('document.introduces', { clinic: clinicName })}</p>
<div class="two">${this.personLines()}${this.line('document.arrivedAt', formatDateTime(this.locale, v.arrivedAt))}</div>
${this.part('recordSummary')}
${this.line('document.clinicalSigns', signs.filter(Boolean).join(' '))}
${this.vitalsTable()}
${this.line('document.vitals.oxygen', r.spO2 === null ? this.word('document.vitals.notMeasured') : `${r.spO2}%`)}
${this.line('document.allergies', this.allergies())}
${this.testResults()}
${this.line('document.parts.diagnosis', this.allDiagnoses())}
${this.line('document.done', letter.treatment)}
${this.procedures()}
${r.prescription ? this.line('document.prescribed', this.medicineNames()) : ''}
${this.line('document.condition', letter.condition)}
${this.part('transfer')}
${this.line('document.transferReason', this.coded('document.transferReasons', r.transferReason))}
${this.line('document.plan', letter.plan || this.word('document.planByReceiver'))}
${this.line('document.transport', this.coded('document.transports', letter.transport))}
${this.line('document.companion', letter.companion || this.word('document.none'))}
${letter.contact ? this.line('document.contact', letter.contact) : ''}
${
  r.transferReason === 'PATIENT_REQUEST'
    ? `<div class="commitment">${this.part('commitment')}<p>${this.t('document.commitment')}</p><p>${this.t('document.commitmentSign')}</p></div>`
    : ''
}
${this.signature('document.representative', r.signedById, r.signedAt)}`;
  }

  // ── Pieces ─────────────────────────────────────────────────────────────

  private numbers(
    kind: PrintedDocument['kind'],
    rx: Prescription | null,
  ): string {
    const row = (key: MessageKey, value: string) =>
      `<p>${this.t(key)} <b>${text(value)}</b></p>`;
    return [
      kind === 'RECORD' ? `<p>${this.t('document.form')}</p>` : '',
      kind === 'PRESCRIPTION'
        ? row(
            'document.prescriptionCode',
            rx?.code ?? this.word('document.codeLater'),
          )
        : '',
      row('document.visitCode', this.visit.code),
      row('document.patientCode', this.visit.patientProfile.patientCode),
    ].join('');
  }

  private personLines(isShort = false): string {
    const { patientProfile: p, visitDate } = this.visit;
    const months = p.dateOfBirth && ageInMonths(p.dateOfBirth, visitDate);
    const age =
      months === null
        ? ''
        : months < CHILD_MONTHS
          ? this.word('document.ageMonths', { months })
          : this.word('document.age', { years: Math.floor(months / 12) });
    const born =
      p.dateOfBirth && `${formatDate(this.locale, p.dateOfBirth)}, ${age}`;
    return [
      this.line('document.fullName', p.fullName),
      this.line('document.born', born),
      this.line('document.gender', this.coded('document.genders', p.gender)),
      this.line('document.nationalId', p.nationalId),
      ...(isShort
        ? []
        : [
            this.line('document.occupation', p.occupation),
            this.line('document.ethnicity', p.ethnicity),
            this.line('document.nationality', p.nationality),
            this.line('document.phoneNumber', p.phone),
          ]),
      this.line('document.address', p.address, true),
    ].join('');
  }

  private vitalsTable(): string {
    const { record: r } = this;
    const perMinute = this.word('document.vitals.perMinute');
    const pressure =
      r.systolic && r.diastolic
        ? `${r.systolic}/${r.diastolic}`
        : r.bloodPressure;
    const cells: [MessageKey, string | null, string][] = [
      ['document.vitals.pulse', this.number(r.heartRate), perMinute],
      ['document.vitals.temperature', this.number(r.temperature), '°C'],
      ['document.vitals.bloodPressure', pressure, 'mmHg'],
      ['document.vitals.breathing', this.number(r.respiratoryRate), perMinute],
      ['document.vitals.weight', this.number(r.weightKg), 'kg'],
    ];
    return `<div class="vitals">${cells
      .map(
        ([key, value, unit]) =>
          `<div><span class="label">${this.t(key)}</span><b>${
            value
              ? `${text(value)} ${text(unit)}`
              : this.t('document.vitals.notMeasured')
          }</b></div>`,
      )
      .join('')}</div>`;
  }

  private tests(): Order[] {
    return this.visit.orders.filter((o) => !o.service?.isProcedure);
  }

  private testResults(): string {
    const label = this.t('document.testResults');
    const done = this.tests().filter((o) => o.progress === 'APPROVED');
    if (done.length === 0) {
      return `<p><span class="label">${label}:</span> ${this.t('document.none')}</p>`;
    }
    const items = done.map((o) => {
      const values = o.values.map((value) => {
        const name =
          this.locale === 'en' ? (value.nameEn ?? value.name) : value.name;
        const flag =
          value.flag === 'NORMAL'
            ? ''
            : ` (${this.word(`document.flags.${value.flag}`)})`;
        return `${name} ${this.number(value.value)} ${value.unit}${flag}`;
      });
      const found = [values.join('; '), o.resultText].filter(Boolean);
      return `<li><b>${text(o.serviceName)}.</b> ${text(found.join('. '))}</li>`;
    });
    return `<p class="label">${label}:</p><ul>${items.join('')}</ul>`;
  }

  private notDone(): string {
    const skipped = this.visit.orders.filter((o) => o.progress === 'NOT_DONE');
    if (skipped.length === 0) return '';
    return this.line(
      'document.notDone',
      skipped
        .map(
          (o) =>
            o.serviceName + (o.notDoneReason ? ` (${o.notDoneReason})` : ''),
        )
        .join('; '),
    );
  }

  private procedures(): string {
    const done = this.visit.orders.flatMap(({ procedure, ...order }) => {
      if (!procedure) return [];
      const medicines = procedure.medicines.map((m) =>
        [m.name, m.dose, m.lot].filter(Boolean).join(' '),
      );
      return [
        [
          `${order.serviceName}, ${formatDateTime(this.locale, procedure.doneAt)}`,
          procedure.note,
          medicines.join(', '),
          procedure.reaction,
        ]
          .filter(Boolean)
          .join('. '),
      ];
    });
    return done.length ? this.line('document.procedures', done.join('; ')) : '';
  }

  private specialties(): string {
    const parts = this.visit.doctors.filter(
      (d) => d.role === 'INVITED' && d.status === 'SIGNED',
    );
    if (parts.length === 0) return '';
    return (
      this.part('specialties') +
      parts
        .map(
          (d) =>
            `<div class="part"><b>${text(d.doctor.fullName)}</b><p>${text(d.opinion)}</p>${this.signedLine(d.signedAt)}</div>`,
        )
        .join('')
    );
  }

  private medicines(rx: Prescription): string {
    const items = rx.items.map((item) => {
      const quantity = String(item.quantity).padStart(2, '0');
      return `<li><div><b>${text(item.medicineName)}</b><span>${quantity} ${text(item.unit)}</span></div><p>${text(howToTake(item, this.locale))}</p></li>`;
    });
    return `<ol class="medicines">${items.join('')}</ol>`;
  }

  private addenda(): string {
    const { addenda } = this.record;
    if (addenda.length === 0) return '';
    return (
      this.part('addenda') +
      addenda
        .map((a) => {
          const by = this.doc.signers.get(a.signedById)?.fullName;
          return `<div class="part"><b>${text(a.reason)}</b><p>${text(a.content)}</p>${text(by)}, ${this.signedLine(a.signedAt)}</div>`;
        })
        .join('')
    );
  }

  private signature(
    role: MessageKey,
    byId: string | null,
    at: Date | null,
  ): string {
    const signer = this.doc.signers.get(byId ?? '');
    const box =
      signer && at
        ? `<div class="signature"><b>${text(signer.fullName)}</b>${
            signer.licenseNumber
              ? `<p>${this.t('document.license', { number: signer.licenseNumber })}</p>`
              : ''
          }${this.signedLine(at)}</div>`
        : `<div class="signature unsigned">${this.t('document.unsigned')}</div>`;
    return `<footer><div><b>${this.t(role)}</b>${box}</div></footer>`;
  }

  private signedLine(at: Date | null): string {
    if (!at) return '';
    const time = formatDateTime(this.locale, at);
    return `<p>${this.t('document.signedAt', { time })}</p>`;
  }

  // ── Words ──────────────────────────────────────────────────────────────

  private prescription(): Prescription | null {
    const { prescription, allPrescriptions } = this.record;
    const { prescriptionId } = this.doc;
    if (!prescriptionId) return prescription;
    return (
      [prescription, ...allPrescriptions].find(
        (p) => p?.id === prescriptionId,
      ) ?? null
    );
  }

  private allergies(): string {
    const { allergyStatus, allergyList } = this.visit.patientProfile;
    if (allergyStatus === 'UNKNOWN') {
      return this.word('document.allergiesUnknown');
    }
    if (allergyStatus === 'NONE') return this.word('document.allergiesNone');
    return allergyList
      .map((a) => a.substance + (a.reaction ? ` (${a.reaction})` : ''))
      .join('; ');
  }

  private mainDiagnosis(): string {
    const { diagnosisName: name, diagnosisCode: code } = this.record;
    return [name, code && `(${code})`].filter(Boolean).join(' ');
  }

  private otherDiagnoses(): string {
    const others = (this.record.secondaryDiagnoses ??
      []) as unknown as Diagnosis[];
    return others.map((d) => `${d.name} (${d.code})`).join('; ');
  }

  private allDiagnoses(): string {
    return [this.mainDiagnosis(), this.otherDiagnoses()]
      .filter(Boolean)
      .join('; ');
  }

  private medicineNames(): string {
    const items = this.record.prescription?.items ?? [];
    return items.map((i) => i.medicineName).join(', ');
  }

  private organTexts(): string[] {
    return Object.values(
      (this.record.organExam ?? {}) as Record<string, string>,
    );
  }

  private outcome(): string {
    return this.coded('document.outcomes', this.record.outcome);
  }

  private followUp(): string {
    const { followUpDate } = this.record;
    if (!followUpDate) return '';
    return this.word('document.followUp', {
      date: followUpDate.toISOString(),
    });
  }

  private nextSteps(): string {
    return [this.record.advice, this.followUp()].filter(Boolean).join(' ');
  }

  private number(value: { toString(): string } | null): string | null {
    if (value === null) return null;
    return new Intl.NumberFormat(this.locale, {
      maximumFractionDigits: 3,
    }).format(Number(value));
  }

  private word(key: MessageKey, params?: MessageParams): string {
    return translate(this.locale, key, params);
  }

  private t(key: MessageKey, params?: MessageParams): string {
    return text(this.word(key, params));
  }

  /** Words for a code. Older records hold plain text: that prints as it is. */
  private coded(group: string, code: string | null | undefined): string {
    return codedWords(this.locale, group, code);
  }

  private part(name: string): string {
    return `<h2>${this.t(`document.parts.${name}` as MessageKey)}</h2>`;
  }

  private paragraph(...texts: (string | null)[]): string {
    return `<p>${this.orEmpty(texts.filter(Boolean).join(' '))}</p>`;
  }

  private orEmpty(value: string | null | undefined): string {
    return value
      ? text(value)
      : `<span class="empty">${this.t('document.notWritten')}</span>`;
  }

  private line(
    key: MessageKey,
    value: string | null | undefined,
    isWide = false,
  ): string {
    return `<p${isWide ? ' class="wide"' : ''}><span class="label">${this.t(key)}:</span> ${this.orEmpty(value)}</p>`;
  }
}
