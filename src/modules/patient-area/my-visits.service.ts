import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { courseOf, dayPartsOf } from 'src/core/patients/medicine-times';
import { isPublished, needsExplaining } from 'src/core/patients/result-rules';
import { nowOf } from 'src/core/patients/visit-now';
import {
  FLOW_CATEGORY,
  FlowConfig,
  readFlowConfig,
} from 'src/core/visits/flow-config';
import { followUpPrice, followUpUntil } from 'src/core/visits/follow-up';
import { heldForFee } from 'src/core/visits/visit-flow';
import { VisitReader } from 'src/core/visits/visit-reader';
import { FamilyService } from 'src/modules/access/family.service';
import { PatientAccessService } from 'src/modules/access/patient-access.service';

const DAY_MS = 86_400_000;
/** How long a new result, or a changed prescription, is pointed out. */
const NEWS_DAYS = 30;
const REPLACED_DAYS = 14;
/** After this the advice to come back is history. */
const FOLLOW_UP_DAYS = 60;

export const doctorRow = {
  select: {
    id: true,
    fullName: true,
    avatar: true,
    doctorProfile: {
      select: {
        id: true,
        specialties: true,
        room: { select: { id: true, name: true } },
      },
    },
  },
} as const;

const itemRow = {
  id: true,
  medicineName: true,
  medicineId: true,
  dosage: true,
  frequency: true,
  routeCode: true,
  frequencyCode: true,
  timingCode: true,
  durationDays: true,
  quantity: true,
  unit: true,
  instructions: true,
} as const satisfies Prisma.PrescriptionItemSelect;

const visitRow = {
  id: true,
  code: true,
  bookingId: true,
  visitDate: true,
  status: true,
  station: true,
  missedCalls: true,
  endReason: true,
  patientNotes: true,
  patientProfileId: true,
  currentDoctorId: true,
  urgent: true,
  directService: true,
  patientProfile: { select: { fullName: true } },
  doctor: doctorRow,
  currentDoctor: doctorRow,
  booking: { select: { startTime: true, patientNotes: true } },
  charges: {
    where: { status: { not: 'DROPPED' } },
    select: {
      id: true,
      kind: true,
      refId: true,
      amount: true,
      status: true,
    },
  },
  orders: {
    select: {
      id: true,
      serviceId: true,
      serviceName: true,
      progress: true,
      sentOutTo: true,
      expectedAt: true,
      approvedAt: true,
      explanation: true,
      resultText: true,
      specialistNote: true,
      resultFileUrl: true,
      files: true,
      isAbnormal: true,
      alert: { select: { id: true } },
      values: { orderBy: { sortOrder: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  },
  medicalRecord: {
    select: {
      id: true,
      signedAt: true,
      signedById: true,
      chiefComplaint: true,
      illnessHistory: true,
      diagnosisName: true,
      secondaryDiagnoses: true,
      advice: true,
      outcome: true,
      followUpDate: true,
      followUpNote: true,
      transferLetter: true,
      systolic: true,
      diastolic: true,
      heartRate: true,
      temperature: true,
      respiratoryRate: true,
      spO2: true,
      weightKg: true,
      heightCm: true,
      bmi: true,
      addenda: { orderBy: { signedAt: 'asc' } },
      prescription: {
        select: {
          id: true,
          code: true,
          signedAt: true,
          fulfilledAt: true,
          dispenseStatus: true,
          replaceReason: true,
          replaces: {
            select: {
              code: true,
              items: { select: { medicineName: true } },
            },
          },
          items: { select: itemRow, orderBy: { sortOrder: 'asc' } },
        },
      },
    },
  },
  doctors: {
    where: { role: 'INVITED', status: 'SIGNED' },
    select: { notes: true, doctor: doctorRow },
  },
} as const satisfies Prisma.VisitSelect;

type VisitRow = Prisma.VisitGetPayload<{ select: typeof visitRow }>;
type OrderRow = VisitRow['orders'][number];

const signedAtOf = (visit: VisitRow) => visit.medicalRecord?.signedAt ?? null;

const published = (visit: VisitRow): OrderRow[] =>
  visit.orders.filter((o) => isPublished(o, signedAtOf(visit)));

/** The visits, results and medicines of a family, as far as they may be read. */
@Injectable()
export class MyVisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly access: PatientAccessService,
    private readonly reader: VisitReader,
  ) {}

  /** Every visit of everybody whose record is open, the newest first. */
  async list(user: AuthUser) {
    const visits = await this.visitsOf(await this.family.openIds(user.id));
    const reads = await this.prisma.visitRead.findMany({
      where: { userId: user.id, visitId: { in: visits.map((v) => v.id) } },
    });
    const readAt = new Map(reads.map((r) => [r.visitId, r.readAt]));
    const [ahead, config] = await Promise.all([
      this.peopleAhead(visits),
      this.config(),
    ]);
    return visits.map((visit) => ({
      ...this.summary(visit, config),
      ahead: ahead.get(visit.id) ?? null,
      hasNews: this.hasNews(visit, readAt.get(visit.id)),
    }));
  }

  async detail(id: string, user: AuthUser) {
    const visit = await this.prisma.visit.findUnique({
      where: { id },
      select: visitRow,
    });
    if (!visit) this.refuseMissing();
    await this.access.open(user, visit.patientProfileId, ['care.self'], {
      action: 'RECORD_VIEW',
      entityType: 'Visit',
      entityId: id,
    });
    const all = await this.visitsOf([visit.patientProfileId]);
    const signedAt = signedAtOf(visit);
    if (signedAt) {
      await this.prisma.visitRead.upsert({
        where: { userId_visitId: { userId: user.id, visitId: id } },
        create: { userId: user.id, visitId: id },
        update: { readAt: new Date() },
      });
    }
    const record = signedAt ? visit.medicalRecord : null;
    const names = await this.reader.names([
      record?.signedById,
      ...(record?.addenda.map((a) => a.signedById) ?? []),
    ]);
    const [ahead, config] = await Promise.all([
      this.peopleAhead([visit]),
      this.config(),
    ]);
    return {
      ...this.summary(visit, config),
      ahead: ahead.get(id) ?? null,
      /** What happens today, without results: those come with the signature. */
      steps: visit.orders.map((o) => ({
        id: o.id,
        serviceId: o.serviceId,
        serviceName: o.serviceName,
        progress: o.progress,
        sentOutTo: o.sentOutTo,
        expectedAt: o.expectedAt,
      })),
      record: record && {
        signedAt,
        signedBy: names.get(record.signedById ?? '') ?? null,
        reason: record.chiefComplaint,
        illnessHistory: record.illnessHistory,
        diagnosisName: record.diagnosisName,
        secondaryDiagnoses: record.secondaryDiagnoses,
        advice: record.advice,
        outcome: record.outcome,
        followUpDate: record.followUpDate,
        followUpNote: record.followUpNote,
        hasTransferLetter: record.transferLetter !== null,
        addenda: record.addenda.map((a) => ({
          id: a.id,
          reason: a.reason,
          content: a.content,
          signedAt: a.signedAt,
          signedBy: names.get(a.signedById) ?? null,
        })),
      },
      vitals: record && this.vitals(record),
      otherDoctors: record
        ? visit.doctors.map(({ notes, ...part }) => ({
            ...part,
            opinion: notes,
          }))
        : [],
      prescription: record?.prescription ?? null,
      results: published(visit).map((o) => this.result(o, visit, all)),
      /** Something is still being made, or the doctor has yet to speak about it. */
      resultsToCome: visit.orders.some(
        (o) =>
          o.progress !== 'NOT_DONE' &&
          (!isPublished(o, signedAt) || needsExplaining(o)),
      ),
    };
  }

  /** The newest result of every test, for each person. */
  async results(user: AuthUser) {
    const visits = await this.visitsOf(await this.family.openIds(user.id));
    const seen = new Set<string>();
    const newest = visits.flatMap((visit) =>
      published(visit).flatMap((order) => {
        const key = `${visit.patientProfileId}:${order.serviceId ?? order.serviceName}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [
          {
            ...this.result(order, visit, visits),
            visitId: visit.id,
            visitDate: visit.visitDate,
            patientProfileId: visit.patientProfileId,
            patientName: visit.patientProfile.fullName,
          },
        ];
      }),
    );
    await this.logReading(user, newest);
    return newest;
  }

  async medicines(user: AuthUser) {
    const openIds = await this.family.openIds(user.id);
    const [visits, people] = await Promise.all([
      this.visitsOf(openIds),
      this.prisma.patientProfile.findMany({
        where: { id: { in: openIds } },
        select: {
          id: true,
          fullName: true,
          allergyStatus: true,
          allergyList: {
            select: {
              id: true,
              substance: true,
              reaction: true,
              needsConfirming: true,
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
    ]);
    const today = getClinicTodayUtc();
    const courses = visits.flatMap((visit) => {
      const prescription = visit.medicalRecord?.prescription;
      if (!signedAtOf(visit) || !prescription?.signedAt) return [];
      const { dispenseStatus, fulfilledAt, signedAt } = prescription;
      const isWaiting =
        dispenseStatus === 'WAITING' || dispenseStatus === 'READY';
      const start = getClinicTodayUtc(fulfilledAt ?? signedAt);
      return prescription.items.map((item) => {
        const course = courseOf(start, item.durationDays, today);
        return {
          ...item,
          ...course,
          isCurrent: course.isCurrent && !isWaiting,
          isWaiting,
          dayParts: dayPartsOf(item),
          visitId: visit.id,
          visitDate: visit.visitDate,
          diagnosisName: visit.medicalRecord?.diagnosisName ?? null,
          patientProfileId: visit.patientProfileId,
          patientName: visit.patientProfile.fullName,
          doctorId: visit.doctor.id,
          isPaid: !visit.charges.some((c) => c.status === 'UNPAID'),
        };
      });
    });
    await this.logReading(user, courses);
    return { people, courses, replaced: this.replaced(visits, today) };
  }

  /**
   * Who was asked to come back and has neither an appointment nor been there
   * since. The price is what the cash desk will ask, see VisitStore.
   */
  async followUps(userId: string) {
    const ids = await this.family.openIds(userId);
    const today = getClinicTodayUtc();
    const [visits, bookings, config, fees] = await Promise.all([
      this.visitsOf(ids),
      this.prisma.booking.findMany({
        where: {
          patientProfileId: { in: ids },
          appointment: 'BOOKED',
          bookingDate: { gte: today },
        },
        select: { patientProfileId: true, doctorId: true },
      }),
      this.config(),
      this.prisma.doctorProfile.findMany({
        select: { userId: true, consultationFee: true },
      }),
    ]);
    const feeOf = new Map(
      fees.map((f) => [f.userId, Number(f.consultationFee ?? 0)]),
    );
    const pair = (patient: string, doctor: string) => `${patient}:${doctor}`;
    const done = new Set(
      bookings.map((b) => pair(b.patientProfileId, b.doctorId)),
    );
    return visits.flatMap((visit) => {
      const key = pair(visit.patientProfileId, visit.doctor.id);
      // Only the newest visit to this doctor counts
      if (done.has(key) || visit.status === 'LEFT_EARLY') return [];
      done.add(key);
      const due = visit.medicalRecord?.followUpDate;
      if (!signedAtOf(visit) || !due) return [];
      if (today.getTime() - due.getTime() > FOLLOW_UP_DAYS * DAY_MS) return [];
      const until = followUpUntil(due, config);
      const price = followUpPrice(
        feeOf.get(visit.doctor.id) ?? 0,
        config,
        due,
        today,
      );
      return [
        {
          visitId: visit.id,
          patientProfileId: visit.patientProfileId,
          patientName: visit.patientProfile.fullName,
          doctor: visit.doctor,
          diagnosisName: visit.medicalRecord?.diagnosisName ?? null,
          followUpDate: due,
          price,
          priceUntil: price === null ? null : until,
        },
      ];
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private visitsOf(patientProfileIds: string[]): Promise<VisitRow[]> {
    return this.prisma.visit.findMany({
      where: { patientProfileId: { in: patientProfileIds } },
      select: visitRow,
      orderBy: [{ visitDate: 'desc' }, { arrivedAt: 'desc' }],
    });
  }

  private async config() {
    return readFlowConfig(
      await this.prisma.systemConfig.findMany({
        where: { category: FLOW_CATEGORY },
        select: { key: true, value: true },
      }),
    );
  }

  private summary(visit: VisitRow, config: FlowConfig) {
    const signedAt = signedAtOf(visit);
    const due = visit.charges.filter(
      (c) => c.status === 'UNPAID' || c.status === 'OWED',
    );
    const dueAmount = due.reduce((sum, c) => sum + c.amount, 0);
    return {
      id: visit.id,
      code: visit.code,
      now: nowOf({
        ...visit,
        dueAmount,
        isHeld: heldForFee(visit, config),
        dispenseStatus: signedAt
          ? (visit.medicalRecord?.prescription?.dispenseStatus ?? null)
          : null,
      }),
      bookingId: visit.bookingId,
      patientProfileId: visit.patientProfileId,
      patientName: visit.patientProfile.fullName,
      visitDate: visit.visitDate,
      status: visit.status,
      station: visit.station,
      missedCalls: visit.missedCalls,
      endReason: visit.endReason,
      reason: visit.booking?.patientNotes ?? visit.patientNotes,
      doctor: visit.doctor,
      currentDoctor: visit.currentDoctor,
      isSigned: signedAt !== null,
      diagnosisName: signedAt
        ? (visit.medicalRecord?.diagnosisName ?? null)
        : null,
      resultNames: published(visit).map((o) => ({
        serviceId: o.serviceId,
        serviceName: o.serviceName,
      })),
      hasPrescription:
        signedAt !== null && !!visit.medicalRecord?.prescription?.items.length,
      vitals:
        signedAt && visit.medicalRecord
          ? this.vitals(visit.medicalRecord)
          : null,
      dueAmount,
    };
  }

  private vitals(record: NonNullable<VisitRow['medicalRecord']>) {
    const {
      systolic,
      diastolic,
      heartRate,
      temperature,
      respiratoryRate,
      spO2,
      weightKg,
      heightCm,
      bmi,
    } = record;
    const vitals = {
      systolic,
      diastolic,
      heartRate,
      temperature,
      respiratoryRate,
      spO2,
      weightKg,
      heightCm,
      bmi,
    };
    return Object.values(vitals).some((v) => v !== null) ? vitals : null;
  }

  /** The doctor's words first, then the numbers, with those of the last time. */
  private result(order: OrderRow, visit: VisitRow, all: VisitRow[]) {
    const { id, serviceId, serviceName, approvedAt } = order;
    if (needsExplaining(order)) {
      return { id, serviceId, serviceName, approvedAt, isWithheld: true };
    }
    const before = all
      .filter(
        (v) =>
          v.patientProfileId === visit.patientProfileId &&
          v.visitDate < visit.visitDate,
      )
      .flatMap(published)
      .find((o) => o.serviceId === serviceId && !needsExplaining(o));
    return {
      id,
      serviceId,
      serviceName,
      approvedAt,
      isWithheld: false,
      explanation: order.explanation,
      resultText: order.resultText ?? order.specialistNote,
      isAbnormal: order.isAbnormal,
      files: [
        ...new Set(
          [order.resultFileUrl, ...order.files].filter((f) => f !== null),
        ),
      ],
      values: order.values.map((v) => ({
        code: v.code,
        name: v.name,
        nameEn: v.nameEn,
        unit: v.unit,
        low: v.low,
        high: v.high,
        value: v.value,
        flag: v.flag,
        previous: before?.values.find((p) => p.code === v.code)?.value ?? null,
      })),
    };
  }

  private hasNews(visit: VisitRow, readAt: Date | undefined): boolean {
    const signedAt = signedAtOf(visit);
    const results = published(visit);
    if (!signedAt || results.length === 0) return false;
    const newest = Math.max(
      signedAt.getTime(),
      ...results.map((o) => o.approvedAt?.getTime() ?? 0),
    );
    if (Date.now() - newest > NEWS_DAYS * DAY_MS) return false;
    return !readAt || readAt.getTime() < newest;
  }

  private replaced(visits: VisitRow[], today: Date) {
    return visits.flatMap((visit) => {
      const prescription = visit.medicalRecord?.prescription;
      if (!signedAtOf(visit) || !prescription?.replaces) return [];
      const { signedAt, replaces, replaceReason, items } = prescription;
      const isOld =
        !signedAt ||
        today.getTime() - signedAt.getTime() > REPLACED_DAYS * DAY_MS;
      if (isOld) return [];
      const kept = new Set(items.map((i) => i.medicineName));
      return [
        {
          visitId: visit.id,
          patientProfileId: visit.patientProfileId,
          patientName: visit.patientProfile.fullName,
          oldCode: replaces.code,
          reason: replaceReason,
          stopped: [
            ...new Set(
              replaces.items
                .map((i) => i.medicineName)
                .filter((name) => !kept.has(name)),
            ),
          ],
        },
      ];
    });
  }

  /** How many go in before each patient who waits for a doctor now. */
  private async peopleAhead(visits: VisitRow[]): Promise<Map<string, number>> {
    const waits = visits.filter(
      (v) =>
        v.status === 'OPEN' &&
        (v.station === 'WAITING_DOCTOR' || v.station === 'AWAITING_CONCLUSION'),
    );
    const ahead = new Map<string, number>();
    for (const visit of waits) {
      const line = await this.reader.waiting(
        visit.visitDate,
        visit.currentDoctorId,
      );
      const before = line
        .filter(
          (v) =>
            v.missedCalls === 0 &&
            (v.station === 'WAITING_DOCTOR' ||
              v.station === 'AWAITING_CONCLUSION'),
        )
        .findIndex((v) => v.id === visit.id);
      if (before >= 0) ahead.set(visit.id, before);
    }
    return ahead;
  }

  /** One line for each person whose data was on the screen. */
  private async logReading(
    user: AuthUser,
    rows: { patientProfileId: string }[],
  ): Promise<void> {
    for (const id of new Set(rows.map((r) => r.patientProfileId))) {
      await this.access.open(user, id, ['care.self'], {
        action: 'RECORD_VIEW',
        entityType: 'PatientProfile',
        entityId: id,
      });
    }
  }

  private refuseMissing(): never {
    throw new ApiException(
      'VISIT.NOT_FOUND',
      'Visit not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
