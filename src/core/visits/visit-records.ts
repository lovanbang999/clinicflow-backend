import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AllergySource,
  AllergyStatus,
  Prisma,
  RecordRetention,
  VisitOutcome,
  MedicineQuestion,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { ApiException } from 'src/common/exceptions/api.exception';
import { toSearchTerm } from 'src/common/utils/search-text.util';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { takeFromStock } from '../stock/stock';
import {
  Interaction,
  PrescribedItem,
  interactionsOf,
  isSmallChild,
  newPrescriptionCode,
  problemOf,
} from './prescription-rules';
import { checkRecord } from './record-check';
import { keepUntil, sealOf, toPlainJson } from './record-seal';
import type { NewCharge } from './visit-flow';
import { ageInMonths } from './visit-queue';
import { needsWeight, readPressure, unusualVitals } from './vitals-check';
import { enqueueJobs } from '../connections/connection-jobs';
import { PrismaService } from '../database/prisma/prisma.service';
import { VisitStore } from './visit-store';

type Tx = Prisma.TransactionClient;

export interface VitalsInput {
  /** "120/80": screens and papers that show text. Follows the two numbers. */
  bloodPressure?: string;
  systolic?: number;
  diastolic?: number;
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
  transferLetter?: Prisma.InputJsonObject;
  /** The version the doctor was looking at. Refused when somebody saved since. */
  version?: number;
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
  interactionReason?: string;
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
  visitServiceOrders: {
    include: {
      values: { orderBy: { sortOrder: 'asc' } },
      procedure: { include: { medicines: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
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

const MAX_ALLERGIES = 30;

const allergyText = (
  list: { substance: string; reaction?: string | null }[],
): string | null =>
  list
    .map((a) => (a.reaction ? `${a.substance} (${a.reaction})` : a.substance))
    .join(', ') || null;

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
    confirmed = true,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { row } = await this.store.read(tx, visitId);
      await this.checkVitals(tx, row, vitals, confirmed);
      await this.store.move(tx, visitId, { type: 'VITALS_DONE' }, actorId);
      await tx.medicalRecord.update({
        where: { visitId },
        data: this.vitalsData(vitals),
      });
    });
  }

  /** Unusual numbers are often typing errors: somebody has to say they are right. */
  private async checkVitals(
    tx: Tx,
    visit: { patientProfileId: string; visitDate: Date },
    vitals: VitalsInput,
    confirmed: boolean,
  ): Promise<void> {
    const { dateOfBirth } = await tx.patientProfile.findUniqueOrThrow({
      where: { id: visit.patientProfileId },
      select: { dateOfBirth: true },
    });
    const months = dateOfBirth
      ? ageInMonths(dateOfBirth, visit.visitDate)
      : null;
    if (needsWeight(months) && !vitals.weightKg) {
      throw new ApiException(
        'VITALS.WEIGHT_NEEDED',
        'A child under 6 has to be weighed',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const unusual = confirmed ? [] : unusualVitals(vitals, months);
    if (unusual.length > 0) {
      throw new ApiException(
        'VITALS.CONFIRM',
        `Unusual: ${unusual.join(', ')}`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        'Measure again or confirm',
        { fields: unusual.join(',') },
      );
    }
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
    if (input.version !== undefined) {
      const { version } = await tx.medicalRecord.findUniqueOrThrow({
        where: { visitId },
        select: { version: true },
      });
      if (version !== input.version) {
        throw new ApiException(
          'EMR.VERSION_CONFLICT',
          'Somebody else changed this record',
          HttpStatus.CONFLICT,
          'Load the record again',
        );
      }
    }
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
        transferLetter: input.transferLetter,
        ...(concludes && { diagnosedAt: new Date() }),
        ...(input.chiefComplaint && { symptomsAt: new Date() }),
        version: { increment: 1 },
      },
    });
    await this.store.refreshOldColumns(tx, visitId, doctorId);
  }

  private vitalsData(v: VitalsInput) {
    const { weightKg, heightCm } = v;
    const pressure =
      v.systolic && v.diastolic
        ? { systolic: v.systolic, diastolic: v.diastolic }
        : readPressure(v.bloodPressure);
    return {
      ...pressure,
      bloodPressure: pressure
        ? `${pressure.systolic}/${pressure.diastolic}`
        : v.bloodPressure,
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
    const { count } = await tx.visitDoctor.updateMany({
      where: {
        visitId,
        doctorId,
        role: 'INVITED',
        status: { in: ['WAITING', 'EXAMINING'] },
      },
      data: { notes },
    });
    if (count === 0) {
      throw new ApiException(
        'VISIT.PART_CLOSED',
        'This part is not open',
        HttpStatus.CONFLICT,
      );
    }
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
    const [catalogue, patient, interactions] = await Promise.all([
      tx.medicine.findMany({ where: { id: { in: ids }, isActive: true } }),
      this.patientOf(tx, record.patientProfileId),
      tx.drugInteraction.findMany(),
    ]);
    const medicines = new Map(catalogue.map((m) => [m.id, m]));
    const problem = problemOf(
      inputs.map((i) => ({
        ...i,
        medicine: medicines.get(i.medicineId ?? '') ?? null,
      })),
      patient.allergyList.map((a) => a.substance),
      this.diagnosisCodes(record),
      interactions,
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
        interactionReason: input.interactionReason?.trim() || null,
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
    const interactions = await this.prisma.drugInteraction.findMany();
    const codes = this.diagnosisCodes(record).flatMap((code) => code ?? []);
    return {
      ...this.check(record, patient, interactions),
      interactions: interactionsOf(
        record.prescription?.items ?? [],
        interactions,
      ),
      notifiable: await this.notifiable(this.prisma, codes),
    };
  }

  /** Diseases the commune health station has to hear about within 24 hours. */
  private notifiable(tx: Tx, codes: string[]) {
    return tx.notifiableDisease.findMany({
      where: { code: { in: codes }, isActive: true },
    });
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
      const { required } = this.check(
        record,
        patient,
        await tx.drugInteraction.findMany(),
      );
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
          { id: prescription.id, visitId },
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
      const diseases = await this.notifiable(
        tx,
        this.diagnosisCodes(record).flatMap((code) => code ?? []),
      );
      await tx.diseaseReport.createMany({
        data: diseases.map(({ code, name }) => ({
          visitId,
          code,
          name,
          detectedAt: signedAt,
          detectedById: doctorId,
        })),
        skipDuplicates: true,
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
      const { code } = await tx.visit.findUniqueOrThrow({
        where: { id: visitId },
        select: { code: true },
      });
      await enqueueJobs(tx, {
        kind: 'SIGN_RECORD',
        refId: record.id,
        visitId,
        label: code,
      });
    });
  }

  private check(
    record: RecordRow,
    patient: PatientRow,
    interactions: Interaction[],
  ) {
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
      interactions,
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
    { id, visitId }: { id: string; visitId: string },
    {
      ageMonths,
      weightKg,
    }: { ageMonths: number | null; weightKg: number | null },
    doctorId: string,
    signedAt: Date,
  ): Promise<void> {
    const label = newPrescriptionCode();
    await tx.prescription.update({
      where: { id },
      data: {
        code: label,
        ...(isSmallChild(ageMonths) && { ageMonths }),
        weightKg,
        signedAt,
        signedById: doctorId,
      },
    });
    const job = { refId: id, visitId, label };
    await enqueueJobs(
      tx,
      { ...job, kind: 'SEND_PRESCRIPTION' },
      { ...job, kind: 'SIGN_PRESCRIPTION' },
    );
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
        values: o.values.map((v) => ({ ...v, id: undefined })),
        explanation: o.explanation,
        procedure: o.procedure,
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
      const { id } = await tx.medicalRecordAddendum.create({
        data: {
          ...addendum,
          medicalRecordId: record.id,
          hash: sealOf(toPlainJson({ record: snapshot.hash, ...addendum })),
        },
        select: { id: true },
      });
      const { code } = await tx.visit.findUniqueOrThrow({
        where: { id: visitId },
        select: { code: true },
      });
      await enqueueJobs(tx, {
        kind: 'SIGN_ADDENDUM',
        refId: id,
        visitId,
        label: code,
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
      const days = Math.max(5, ...old.items.map((i) => i.durationDays ?? 0));
      if (Date.now() > old.signedAt.getTime() + days * 86_400_000) {
        throw new ApiException(
          'PRESCRIPTION.TOO_OLD',
          'The prescription is used up: the patient needs a new visit',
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
        { id, visitId },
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
        await takeFromStock(
          tx,
          {
            medicineId: item.medicineId,
            medicineName: item.medicineName,
            quantity: item.quantity,
            prescriptionItemId: item.id,
            visitId,
          },
          actorId,
        );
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
          allergies: allergyText(listed),
        },
      });
    });
  }

  /** Added to the list by the patient, for somebody at the clinic to confirm. */
  reportAllergy(
    patientProfileId: string,
    { substance, reaction }: { substance: string; reaction?: string },
    actorId: string,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('sclinic.allergy_list', 'on', true)`;
      await tx.$queryRaw`SELECT id FROM patient_profiles WHERE id = ${patientProfileId} FOR NO KEY UPDATE`;
      const { allergyList } = await tx.patientProfile.findUniqueOrThrow({
        where: { id: patientProfileId },
        select: { allergyList: { orderBy: { createdAt: 'asc' } } },
      });
      const isKnown = allergyList.some(
        (a) => toSearchTerm(a.substance) === toSearchTerm(substance),
      );
      if (isKnown || allergyList.length >= MAX_ALLERGIES) return;
      await tx.patientAllergy.create({
        data: {
          patientProfileId,
          substance,
          reaction,
          source: AllergySource.PATIENT,
          needsConfirming: true,
          createdById: actorId,
        },
      });
      await tx.patientProfile.update({
        where: { id: patientProfileId },
        data: {
          allergyStatus: 'KNOWN',
          allergies: allergyText([...allergyList, { substance, reaction }]),
        },
      });
    });
  }

  // ── Between the pharmacy and the doctor ────────────────────────────────

  askDoctor(
    visitId: string,
    input: { medicineName: string; question: string },
    actorId: string,
  ): Promise<MedicineQuestion> {
    return this.store.transaction(async (tx) => {
      await this.store.read(tx, visitId);
      const { prescription } = await this.recordOf(tx, visitId);
      if (prescription?.dispenseStatus !== 'WAITING') {
        throw new ApiException(
          'PRESCRIPTION.NOT_WAITING',
          'No prescription is waiting at the pharmacy',
          HttpStatus.CONFLICT,
        );
      }
      return tx.medicineQuestion.create({
        data: {
          visitId,
          prescriptionId: prescription.id,
          askedById: actorId,
          ...input,
        },
      });
    });
  }

  async answerPharmacy(
    visitId: string,
    id: string,
    answer: string,
    actorId: string,
  ): Promise<MedicineQuestion> {
    const { count } = await this.prisma.medicineQuestion.updateMany({
      where: { id, visitId, answeredAt: null },
      data: { answer, answeredById: actorId, answeredAt: new Date() },
    });
    if (count === 0) {
      throw new ApiException(
        'PRESCRIPTION.ANSWERED',
        'This question is already answered',
        HttpStatus.CONFLICT,
      );
    }
    return this.prisma.medicineQuestion.findUniqueOrThrow({ where: { id } });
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
