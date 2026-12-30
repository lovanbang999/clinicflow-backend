import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AllergySource,
  AllergyStatus,
  Prisma,
  RecordRetention,
  VisitOutcome,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { ApiException } from 'src/common/exceptions/api.exception';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import {
  PrescribedItem,
  isSmallChild,
  newPrescriptionCode,
  problemOf,
} from './prescription-rules';
import { checkRecord } from './record-check';
import { keepUntil, sealOf, toPlainJson } from './record-seal';
import type { NewCharge } from './visit-flow';
import { ageInMonths } from './visit-queue';
import { PrismaService } from '../database/prisma/prisma.service';
import { VisitStore } from './visit-store';

type Tx = Prisma.TransactionClient;

export interface VitalsInput {
  bloodPressure?: string;
  heartRate?: number;
  respiratoryRate?: number;
  temperature?: number;
  spO2?: number;
  weightKg?: number;
  heightCm?: number;
  bmi?: number;
}

export interface RecordInput extends VitalsInput {
  chiefComplaint?: string;
  illnessHistory?: string;
  medicalHistory?: string;
  familyHistory?: string;
  additionalSymptoms?: string;
  clinicalFindings?: string;
  organExam?: Record<string, string>;
  allergies?: string;
  preliminaryDiagnosis?: string;
  diagnosisCode?: string;
  diagnosisName?: string;
  secondaryDiagnoses?: { code: string; name: string }[];
  treatmentPlan?: string;
  advice?: string;
  doctorNotes?: string;
  followUpDate?: string | Date | null;
  followUpNote?: string;
  outcome?: VisitOutcome;
  transferTo?: string;
  transferReason?: string;
  retention?: RecordRetention;
}

export interface PrescriptionItemInput {
  medicineId?: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  routeCode?: string;
  frequencyCode?: string;
  timingCode?: string;
  durationDays?: number;
  quantity: number;
  unit?: string;
  instructions?: string;
  sortOrder?: number;
  visitServiceOrderId?: string;
  labOrderId?: string;
  allergyReason?: string;
}

export interface PrescriptionInput {
  notes?: string;
  accompaniedBy?: string;
  items?: PrescriptionItemInput[];
}

export interface AllergyInput {
  status: AllergyStatus;
  items?: { substance: string; reaction?: string }[];
}

const recordRows = {
  visit: { select: { id: true, code: true, visitDate: true, status: true } },
  prescription: {
    include: {
      items: { include: { medicine: true }, orderBy: { sortOrder: 'asc' } },
    },
  },
  visitServiceOrders: { orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.MedicalRecordInclude;

type RecordRow = Prisma.MedicalRecordGetPayload<{ include: typeof recordRows }>;

/** Patients keep the address and age they had when the record was signed. */
const patientRows = {
  select: {
    id: true,
    patientCode: true,
    fullName: true,
    dateOfBirth: true,
    gender: true,
    nationalId: true,
    address: true,
    phone: true,
    occupation: true,
    ethnicity: true,
    emergencyContactName: true,
    emergencyContactPhone: true,
    allergyStatus: true,
    allergyList: { select: { substance: true, reaction: true } },
  },
} as const satisfies Prisma.PatientProfileDefaultArgs;

/**
 * What is written about a visit: vital signs, the record, the prescription and
 * the signature under them. Where the patient goes next is up to VisitStore.
 */
@Injectable()
export class VisitRecords {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
  ) {}

  // ── The record ─────────────────────────────────────────────────────────

  /** Measured by a nurse before the doctor, or again at any time. */
  saveVitals(
    visitId: string,
    vitals: VitalsInput,
    actorId: string,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.store.move(tx, visitId, { type: 'VITALS_DONE' }, actorId);
      await tx.medicalRecord.update({
        where: { visitId },
        data: this.vitalsData(vitals),
      });
    });
  }

  /** Only the fields that are given change. */
  saveRecord(
    visitId: string,
    doctorId: string,
    input: RecordInput,
  ): Promise<void> {
    return this.store.transaction((tx) =>
      this.writeRecord(tx, visitId, doctorId, input),
    );
  }

  async writeRecord(
    tx: Tx,
    visitId: string,
    doctorId: string,
    input: RecordInput,
  ): Promise<void> {
    const { state } = await this.store.read(tx, visitId);
    if (state.status !== 'OPEN') this.refuseEnded();
    const { followUpDate, organExam, secondaryDiagnoses } = input;
    const concludes = !!(input.diagnosisName ?? input.diagnosisCode);
    await tx.medicalRecord.update({
      where: { visitId },
      data: {
        ...this.vitalsData(input),
        chiefComplaint: input.chiefComplaint,
        illnessHistory: input.illnessHistory,
        medicalHistory: input.medicalHistory,
        familyHistory: input.familyHistory,
        additionalSymptoms: input.additionalSymptoms,
        clinicalFindings: input.clinicalFindings,
        organExam,
        allergies: input.allergies,
        preliminaryDiagnosis: input.preliminaryDiagnosis,
        diagnosisCode: input.diagnosisCode,
        diagnosisName: input.diagnosisName,
        secondaryDiagnoses,
        treatmentPlan: input.treatmentPlan,
        advice: input.advice,
        doctorNotes: input.doctorNotes,
        followUpDate: followUpDate ? new Date(followUpDate) : followUpDate,
        followUpNote: input.followUpNote,
        outcome: input.outcome,
        transferTo: input.transferTo,
        transferReason: input.transferReason,
        retention: input.retention,
        ...(concludes && { diagnosedAt: new Date() }),
        ...(input.chiefComplaint && { symptomsAt: new Date() }),
        version: { increment: 1 },
      },
    });
    await this.store.refreshOldColumns(tx, visitId, doctorId);
  }

  private vitalsData(v: VitalsInput) {
    const { weightKg, heightCm } = v;
    return {
      bloodPressure: v.bloodPressure,
      heartRate: v.heartRate,
      respiratoryRate: v.respiratoryRate,
      temperature: v.temperature,
      spO2: v.spO2,
      weightKg,
      heightCm,
      bmi:
        weightKg && heightCm
          ? Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10
          : v.bmi,
    };
  }

  /** What an invited doctor found, for the doctor in charge. */
  async savePartNotes(
    tx: Tx,
    visitId: string,
    doctorId: string,
    notes: string,
  ): Promise<void> {
    if (!notes.trim()) {
      throw new ApiException(
        'VISIT.NOTES_NEEDED',
        'Write down your findings first',
        HttpStatus.BAD_REQUEST,
      );
    }
    await tx.visitDoctor.update({
      where: { visitId_doctorId: { visitId, doctorId } },
      data: { notes },
    });
  }

  // ── The prescription ───────────────────────────────────────────────────

  /** A draft until the record is signed. Saving it moves nobody. */
  savePrescription(
    visitId: string,
    doctorId: string,
    input: PrescriptionInput,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { state } = await this.store.read(tx, visitId);
      if (state.status !== 'OPEN') this.refuseEnded();
      if (state.doctorId !== doctorId) {
        throw new ApiException(
          'VISIT.NOT_IN_CHARGE',
          'Only the doctor in charge prescribes',
          HttpStatus.FORBIDDEN,
        );
      }
      const record = await this.recordOf(tx, visitId);
      const items = await this.itemsFromCatalogue(tx, record, input.items);

      if (items.length === 0) {
        await tx.prescription.deleteMany({
          where: { medicalRecordId: record.id },
        });
      } else {
        const data = {
          notes: input.notes,
          accompaniedBy: input.accompaniedBy,
          doctorId,
        };
        const { id } = await tx.prescription.upsert({
          where: { medicalRecordId: record.id },
          create: {
            ...data,
            medicalRecordId: record.id,
            recordId: record.id,
            patientProfileId: record.patientProfileId,
          },
          update: data,
          select: { id: true },
        });
        await tx.prescriptionItem.deleteMany({ where: { prescriptionId: id } });
        await tx.prescriptionItem.createMany({
          data: items.map((item) => ({ ...item, prescriptionId: id })),
        });
      }
      await tx.medicalRecord.update({
        where: { id: record.id },
        data: { prescribedAt: items.length ? new Date() : null },
      });
      await this.store.refreshOldColumns(tx, visitId, doctorId);
    });
  }

  /** Lines with the name, unit and price of the catalogue, after the checks. */
  private async itemsFromCatalogue(
    tx: Tx,
    record: RecordRow,
    inputs: PrescriptionItemInput[] = [],
  ) {
    const ids = inputs.flatMap((i) => i.medicineId ?? []);
    const [catalogue, patient] = await Promise.all([
      tx.medicine.findMany({ where: { id: { in: ids }, isActive: true } }),
      this.patientOf(tx, record.patientProfileId),
    ]);
    const medicines = new Map(catalogue.map((m) => [m.id, m]));
    const problem = problemOf(
      inputs.map((i) => ({
        ...i,
        medicine: medicines.get(i.medicineId ?? '') ?? null,
      })),
      patient.allergyList.map((a) => a.substance),
      this.diagnosisCodes(record),
    );
    if (problem) {
      throw new ApiException(
        problem.code,
        problem.reason,
        HttpStatus.UNPROCESSABLE_ENTITY,
        'This cannot be prescribed',
        problem.params,
      );
    }
    return inputs.map((input, i) => {
      const medicine = medicines.get(input.medicineId!)!;
      return {
        id: randomUUID(),
        medicineId: medicine.id,
        medicineName: nameOf(medicine),
        dosage: input.dosage,
        frequency: input.frequency,
        routeCode: input.routeCode,
        frequencyCode: input.frequencyCode,
        timingCode: input.timingCode,
        durationDays: input.durationDays,
        quantity: input.quantity,
        unit: input.unit ?? medicine.defaultUnit,
        instructions: input.instructions,
        sortOrder: input.sortOrder ?? i,
        // Orders of technicians were called lab orders before Phase 5
        visitServiceOrderId: input.visitServiceOrderId ?? input.labOrderId,
        unitPrice: medicine.defaultPrice,
        allergyReason: input.allergyReason?.trim() || null,
      };
    });
  }

  private diagnosisCodes(record: RecordRow): (string | null)[] {
    const others = (record.secondaryDiagnoses ?? []) as { code?: string }[];
    return [record.diagnosisCode, ...others.map((d) => d.code ?? null)];
  }

  // ── Signing ────────────────────────────────────────────────────────────

  /** What the record still lacks, for the doctor to see before signing. */
  async missing(visitId: string) {
    const record = await this.recordOf(this.prisma, visitId);
    const patient = await this.patientOf(this.prisma, record.patientProfileId);
    return this.check(record, patient);
  }

  /**
   * Signs the record and its prescription: checks them, keeps a copy with a
   * hash, and lets the patient go to the desk. The database refuses any change
   * from here on.
   */
  sign(
    visitId: string,
    doctorId: string,
    emergencyTransfer = false,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.store.read(tx, visitId); // Locks: nobody edits while it is signed
      const record = await this.recordOf(tx, visitId);
      const patient = await this.patientOf(tx, record.patientProfileId);
      const { required } = this.check(record, patient);
      const { prescription } = record;

      await this.store.move(
        tx,
        visitId,
        {
          type: 'SIGN',
          doctorId,
          missing: required,
          emergencyTransfer,
          prescribed: !!prescription,
          medicines: medicineCharges(prescription?.items ?? []),
        },
        doctorId,
      );
      const signedAt = new Date();
      if (prescription) {
        await this.signPrescription(
          tx,
          prescription.id,
          this.particulars(record, patient),
          doctorId,
          signedAt,
        );
      }
      await tx.medicalRecord.update({
        where: { id: record.id },
        data: {
          // The desk may have handed the visit over: the record names who signs
          doctorId,
          signedAt,
          signedById: doctorId,
          retainUntil: keepUntil(
            record.visit?.visitDate ?? getClinicTodayUtc(),
            record.retention,
          ),
        },
      });
      const content = await this.contentToSeal(tx, visitId);
      await tx.medicalRecordSnapshot.create({
        data: {
          medicalRecordId: record.id,
          content,
          hash: sealOf(content),
          signedById: doctorId,
          signedAt,
        },
      });
    });
  }

  private check(record: RecordRow, patient: PatientRow) {
    const items = record.prescription?.items ?? [];
    const result = checkRecord({
      ...record,
      nationalId: patient.nationalId,
      address: patient.address,
      allergyStatus: patient.allergyStatus,
      ...this.particulars(record, patient),
      accompaniedBy: record.prescription?.accompaniedBy ?? null,
      prescribed: items,
    });
    // Allergies or the diagnosis may have changed since the medicine was chosen
    const problem = problemOf(
      items,
      patient.allergyList.map((a) => a.substance),
      this.diagnosisCodes(record),
    );
    if (problem) result.required.push('prescriptionProblem');
    return result;
  }

  private particulars(record: RecordRow, patient: PatientRow) {
    const on = record.visit?.visitDate ?? getClinicTodayUtc();
    return {
      ageMonths: patient.dateOfBirth
        ? ageInMonths(patient.dateOfBirth, on)
        : null,
      weightKg: record.weightKg ? Number(record.weightKg) : null,
    };
  }

  private async signPrescription(
    tx: Tx,
    id: string,
    {
      ageMonths,
      weightKg,
    }: { ageMonths: number | null; weightKg: number | null },
    doctorId: string,
    signedAt: Date,
  ): Promise<void> {
    await tx.prescription.update({
      where: { id },
      data: {
        code: newPrescriptionCode(),
        ...(isSmallChild(ageMonths) && { ageMonths }),
        weightKg,
        signedAt,
        signedById: doctorId,
      },
    });
  }

  /** Everything somebody needs to read the visit in ten years, as it was. */
  private async contentToSeal(
    tx: Tx,
    visitId: string,
  ): Promise<Prisma.InputJsonObject> {
    const record = await this.recordOf(tx, visitId);
    const patient = await this.patientOf(tx, record.patientProfileId);
    const doctors = await tx.visitDoctor.findMany({
      where: { visitId, status: 'SIGNED' },
      select: {
        role: true,
        notes: true,
        doctor: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const { visitServiceOrders, prescription, visit, ...content } = record;
    // Copies for old screens, which may still change
    for (const key of ['visitStep', 'isFinalized', 'version', 'updatedAt']) {
      delete (content as Record<string, unknown>)[key];
    }
    return toPlainJson({
      visit: { code: visit?.code, date: visit?.visitDate },
      patient,
      doctors,
      record: content,
      orders: visitServiceOrders.map((o) => ({
        id: o.id,
        name: o.serviceName,
        progress: o.progress,
        notDoneReason: o.notDoneReason,
        resultText: o.resultText,
        findings: o.findings,
        isAbnormal: o.isAbnormal,
        abnormalNote: o.abnormalNote,
        specialistNote: o.specialistNote,
        completedAt: o.completedAt,
      })),
      prescription: prescription && {
        code: prescription.code,
        notes: prescription.notes,
        weightKg: prescription.weightKg,
        ageMonths: prescription.ageMonths,
        accompaniedBy: prescription.accompaniedBy,
        items: prescription.items.map((i) => ({ ...i, medicine: undefined })),
      },
    }) as Prisma.InputJsonObject;
  }

  /** A signed record is never changed: what comes later is written under it. */
  addAddendum(
    visitId: string,
    doctorId: string,
    { reason, content }: { reason: string; content: string },
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { state } = await this.store.read(tx, visitId);
      const record = await this.recordOf(tx, visitId);
      if (!record.signedAt) this.refuseUnsigned();
      if (state.doctorId !== doctorId) {
        throw new ApiException(
          'VISIT.NOT_IN_CHARGE',
          'Only the doctor who signed can add to the record',
          HttpStatus.FORBIDDEN,
        );
      }
      const snapshot = await tx.medicalRecordSnapshot.findUniqueOrThrow({
        where: { medicalRecordId: record.id },
        select: { hash: true },
      });
      const addendum = {
        reason,
        content,
        signedById: doctorId,
        signedAt: new Date(),
      };
      await tx.medicalRecordAddendum.create({
        data: {
          ...addendum,
          medicalRecordId: record.id,
          hash: sealOf(toPlainJson({ record: snapshot.hash, ...addendum })),
        },
      });
    });
  }

  /** A new prescription with its own code. The old one stays, with a link. */
  replacePrescription(
    visitId: string,
    doctorId: string,
    reason: string,
    input: PrescriptionInput,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.store.read(tx, visitId);
      const record = await this.recordOf(tx, visitId);
      const old = record.prescription;
      if (!old?.signedAt) {
        throw new ApiException(
          'PRESCRIPTION.NOT_SIGNED',
          'There is no signed prescription to replace',
          HttpStatus.CONFLICT,
        );
      }
      const items = await this.itemsFromCatalogue(tx, record, input.items);
      const patient = await this.patientOf(tx, record.patientProfileId);
      const accompaniedBy = input.accompaniedBy ?? old.accompaniedBy;
      const { required } = checkRecord({
        ...record,
        nationalId: patient.nationalId,
        address: patient.address,
        allergyStatus: patient.allergyStatus,
        ...this.particulars(record, patient),
        accompaniedBy,
        prescribed: items.map((i) => ({ ...i, medicine: null })),
      });
      const missing = required.filter((field) =>
        PRESCRIPTION_FIELDS.includes(field),
      );
      if (missing.length > 0 || items.length === 0) {
        throw new ApiException(
          'EMR.RECORD_INCOMPLETE',
          `Missing: ${missing.join(', ')}`,
          HttpStatus.CONFLICT,
          'The prescription is not complete',
          { fields: missing.join(',') || 'prescriptionDetails' },
        );
      }

      const { state } = await this.store.move(
        tx,
        visitId,
        {
          type: 'REPLACE_PRESCRIPTION',
          doctorId,
          medicines: medicineCharges(items),
        },
        doctorId,
        { detail: { reason } },
      );
      const signedAt = new Date();
      await tx.prescription.update({
        where: { id: old.id },
        data: {
          medicalRecordId: null,
          // REPLACE_PRESCRIPTION set these for the new one
          dispenseStatus: old.dispenseStatus,
          fulfilledAt: old.fulfilledAt,
          isFulfilledInternally: old.isFulfilledInternally,
        },
      });
      const { id } = await tx.prescription.create({
        data: {
          medicalRecordId: record.id,
          recordId: record.id,
          patientProfileId: record.patientProfileId,
          doctorId,
          notes: input.notes,
          accompaniedBy,
          dispenseStatus: state.dispense ?? 'WAITING',
          replacesId: old.id,
          replaceReason: reason,
        },
        select: { id: true },
      });
      await tx.prescriptionItem.createMany({
        data: items.map((item) => ({ ...item, prescriptionId: id })),
      });
      await this.signPrescription(
        tx,
        id,
        this.particulars(record, patient),
        doctorId,
        signedAt,
      );
    });
  }

  /** Hands out the medicine and takes it off the stock. */
  dispense(
    visitId: string,
    actorId: string,
    pharmacyInvoiceId?: string,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.store.move(tx, visitId, { type: 'DISPENSE' }, actorId);
      const { prescription } = await this.recordOf(tx, visitId);
      for (const item of prescription?.items ?? []) {
        if (!item.medicineId) continue; // Written before the catalogue was required
        const { count } = await tx.medicine.updateMany({
          where: { id: item.medicineId, stockQuantity: { gte: item.quantity } },
          data: { stockQuantity: { decrement: item.quantity } },
        });
        if (count === 0) {
          throw new ApiException(
            'MEDICINE.OUT_OF_STOCK',
            `Not enough ${item.medicineName} in stock`,
            HttpStatus.CONFLICT,
            'The medicine cannot be handed out',
            { medicine: item.medicineName },
          );
        }
      }
      if (prescription && pharmacyInvoiceId) {
        await tx.prescription.update({
          where: { id: prescription.id },
          data: { pharmacyInvoiceId },
        });
      }
    });
  }

  // ── Allergies ──────────────────────────────────────────────────────────

  /** The whole answer to "are you allergic to anything?", replacing the last one. */
  saveAllergies(
    patientProfileId: string,
    { status, items = [] }: AllergyInput,
    actorId: string,
  ): Promise<void> {
    const listed = status === 'KNOWN' ? items : [];
    if (status === 'KNOWN' && listed.length === 0) {
      throw new ApiException(
        'ALLERGY.SUBSTANCE_NEEDED',
        'Name at least one substance',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.store.transaction(async (tx) => {
      // Stops the trigger that reads the old text field: this is the real answer
      await tx.$executeRaw`SELECT set_config('sclinic.allergy_list', 'on', true)`;
      const now = new Date();
      await tx.patientAllergy.deleteMany({ where: { patientProfileId } });
      await tx.patientAllergy.createMany({
        data: listed.map(({ substance, reaction }) => ({
          patientProfileId,
          substance: substance.trim(),
          reaction,
          source: AllergySource.STAFF,
          confirmedById: actorId,
          confirmedAt: now,
          createdById: actorId,
        })),
      });
      await tx.patientProfile.update({
        where: { id: patientProfileId },
        data: {
          allergyStatus: status,
          allergiesAskedAt: status === 'UNKNOWN' ? null : now,
          allergiesAskedById: status === 'UNKNOWN' ? null : actorId,
          // For screens of before Phase 6. Empty for NONE: they cannot tell the two apart
          allergies: listed.length
            ? listed
                .map((a) =>
                  a.reaction ? `${a.substance} (${a.reaction})` : a.substance,
                )
                .join(', ')
            : null,
        },
      });
    });
  }

  allergiesOf(patientProfileId: string) {
    return this.prisma.patientProfile.findUnique({
      where: { id: patientProfileId },
      select: {
        id: true,
        allergyStatus: true,
        allergiesAskedAt: true,
        allergyList: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  // ── Reading ────────────────────────────────────────────────────────────

  private async recordOf(tx: Tx, visitId: string): Promise<RecordRow> {
    return tx.medicalRecord.findUniqueOrThrow({
      where: { visitId },
      include: recordRows,
    });
  }

  private patientOf(tx: Tx, id: string): Promise<PatientRow> {
    return tx.patientProfile.findUniqueOrThrow({
      where: { id },
      ...patientRows,
    });
  }

  private refuseEnded(): never {
    throw new ApiException(
      'VISIT.ENDED',
      'The visit is over. Write an addendum instead',
      HttpStatus.CONFLICT,
    );
  }

  private refuseUnsigned(): never {
    throw new ApiException(
      'EMR.NOT_SIGNED',
      'The record is not signed yet: change it instead',
      HttpStatus.CONFLICT,
    );
  }
}

type PatientRow = Prisma.PatientProfileGetPayload<typeof patientRows>;

const PRESCRIPTION_FIELDS = [
  'allergies',
  'prescriptionDetails',
  'dateOfBirth',
  'weight',
  'accompaniedBy',
];

const nameOf = (m: { genericName: string; concentration: string | null }) =>
  [m.genericName, m.concentration].filter(Boolean).join(' ');

function medicineCharges(
  items: (Pick<PrescribedItem, 'medicineName'> & {
    id: string;
    quantity: number;
    unitPrice: Prisma.Decimal | null;
  })[],
): NewCharge[] {
  return items.map((item) => ({
    id: randomUUID(),
    kind: 'MEDICINE',
    refId: item.id,
    name: item.medicineName,
    quantity: item.quantity,
    listPrice: Math.round(Number(item.unitPrice ?? 0) * item.quantity),
  }));
}
