import { Injectable } from '@nestjs/common';
import { PerformerType, Prisma, StaffRole } from '@prisma/client';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { usableBatches } from 'src/core/stock/stock';
import { VisitReader } from 'src/core/visits/visit-reader';
import { unusualOn } from 'src/core/visits/vitals-check';
import { PatientAccessService } from 'src/modules/access/patient-access.service';

const DAY_MS = 86_400_000;
/** Work that is older than this was forgotten, not waiting. */
const WORK_DAYS = 30;

const person = { select: { id: true, fullName: true } } as const;
const patient = {
  select: {
    id: true,
    patientCode: true,
    fullName: true,
    dateOfBirth: true,
    gender: true,
    phone: true,
    allergyStatus: true,
    allergyList: {
      select: { substance: true, reaction: true, needsConfirming: true },
    },
  },
} as const;

const boardRow = {
  id: true,
  code: true,
  bookingId: true,
  status: true,
  station: true,
  stationSince: true,
  urgent: true,
  priorityReason: true,
  pregnant: true,
  pausedAt: true,
  missedCalls: true,
  directService: true,
  arrivedAt: true,
  seenAt: true,
  signedAt: true,
  endedAt: true,
  endReason: true,
  patientNotes: true,
  visitDate: true,
  doctorId: true,
  currentDoctorId: true,
  doctor: person,
  currentDoctor: person,
  booking: { select: { startTime: true, patientNotes: true } },
  patientProfile: patient,
  doctors: {
    where: { status: { not: 'CANCELLED' } },
    select: { doctorId: true, role: true, status: true, doctor: person },
    orderBy: { createdAt: 'asc' },
  },
  orders: {
    select: {
      id: true,
      serviceId: true,
      serviceName: true,
      progress: true,
      performerType: true,
      sentOutTo: true,
      expectedAt: true,
      service: { select: { isProcedure: true, preparationNotes: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
  charges: {
    select: { amount: true, status: true, refundDue: true, kind: true },
  },
  medicalRecord: {
    select: {
      systolic: true,
      diastolic: true,
      heartRate: true,
      temperature: true,
      spO2: true,
      respiratoryRate: true,
      weightKg: true,
      heightCm: true,
      prescription: { select: { dispenseStatus: true, signedAt: true } },
    },
  },
  medicineQuestions: {
    where: { answeredAt: null },
    select: { id: true, medicineName: true, question: true },
  },
} as const satisfies Prisma.VisitSelect;

type BoardRow = Prisma.VisitGetPayload<{ select: typeof boardRow }>;

const sum = (
  rows: BoardRow['charges'],
  when: (c: BoardRow['charges'][0]) => boolean,
) => rows.filter(when).reduce((total, c) => total + c.amount, 0);

/** One line on a waiting list, with sums instead of every line of the bill. */
function toLine({ charges, medicalRecord, ...visit }: BoardRow) {
  const { prescription = null, ...vitals } = medicalRecord ?? {};
  const dueAmount = sum(
    charges,
    (c) => c.status === 'UNPAID' || c.status === 'OWED',
  );
  const refundAmount = sum(charges, (c) => c.refundDue);
  return {
    ...visit,
    vitals: medicalRecord ? vitals : null,
    unusualVitals: unusualOn(vitals, visit),
    dueAmount,
    refundAmount,
    /** For the desk, which may know that there is something, not how much. */
    owes: dueAmount > 0,
    getsBack: refundAmount > 0,
    medicineStep: prescription?.signedAt ? prescription.dispenseStatus : null,
  };
}

const orderRow = {
  id: true,
  serviceId: true,
  serviceName: true,
  progress: true,
  performerType: true,
  performedBy: true,
  performer: person,
  note: true,
  repeatReason: true,
  radiationReason: true,
  redoReason: true,
  sampleCode: true,
  sampledAt: true,
  sentOutTo: true,
  sentOutAt: true,
  carrier: true,
  expectedAt: true,
  startedAt: true,
  completedAt: true,
  approvedAt: true,
  createdAt: true,
  orderedBy: true,
  resultText: true,
  specialistNote: true,
  isAbnormal: true,
  resultFileUrl: true,
  files: true,
  values: { orderBy: { sortOrder: 'asc' } },
  previousResults: true,
  resultById: true,
  approvedById: true,
  alert: true,
  procedure: { include: { medicines: true } },
  service: {
    select: {
      isProcedure: true,
      needsSample: true,
      radiation: true,
      invasive: true,
      usesMedicine: true,
      observeMinutes: true,
      fastingHours: true,
      preparationNotes: true,
      parameters: { orderBy: { sortOrder: 'asc' } },
    },
  },
  visit: {
    select: {
      id: true,
      code: true,
      status: true,
      urgent: true,
      pregnant: true,
      visitDate: true,
      priorityReason: true,
      doctor: person,
      patientProfile: patient,
      charges: { select: { refId: true, status: true } },
    },
  },
} as const satisfies Prisma.VisitServiceOrderSelect;

/** The waiting lists of every room. */
@Injectable()
export class BoardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly access: PatientAccessService,
  ) {}

  /** Everybody who came on a day, in every state. */
  async day(date: string | undefined, user: AuthUser) {
    const visits = await this.prisma.visit.findMany({
      where: {
        visitDate: date
          ? new Date(`${date}T00:00:00.000Z`)
          : getClinicTodayUtc(),
      },
      select: boardRow,
      orderBy: { arrivedAt: 'asc' },
    });
    return this.access.redactOthers(user, visits.map(toLine));
  }

  /** What waits for one doctor: patients, late results, alerts, questions. */
  async doctor(doctorId: string) {
    const today = getClinicTodayUtc();
    const [visits, lateResults, alerts, queue] = await Promise.all([
      this.prisma.visit.findMany({
        where: {
          visitDate: today,
          doctors: { some: { doctorId, status: { not: 'CANCELLED' } } },
        },
        select: boardRow,
        orderBy: { arrivedAt: 'asc' },
      }),
      this.prisma.visitServiceOrder.findMany({
        where: {
          orderedBy: doctorId,
          progress: 'APPROVED',
          visit: { status: { not: 'OPEN' } },
        },
        select: orderRow,
        orderBy: { approvedAt: 'asc' },
      }),
      this.prisma.criticalAlert.findMany({
        where: { doctorId, acknowledgedAt: null },
        select: {
          ...{
            id: true,
            orderId: true,
            visitId: true,
            finding: true,
            raisedAt: true,
          },
        },
      }),
      this.reader.waiting(today, doctorId),
    ]);
    const place = new Map(queue.map((v, i) => [v.id, i]));
    return {
      visits: visits
        .map((visit) => ({
          ...toLine(visit),
          place: place.get(visit.id) ?? null,
        }))
        .sort((a, b) => (a.place ?? 1e6) - (b.place ?? 1e6)),
      lateResults,
      alerts,
    };
  }

  /** Orders of a laboratory, an X-ray room or a procedure room. */
  async orders(user: AuthUser, procedures: boolean) {
    const today = getClinicTodayUtc();
    const performsAll =
      user.roles.includes(StaffRole.TECHNICIAN) ||
      user.roles.includes(StaffRole.NURSE);
    const orders = await this.prisma.visitServiceOrder.findMany({
      where: {
        visit: { status: { not: 'LEFT_EARLY' } },
        service: { isProcedure: procedures },
        // A doctor does what was given to them by name
        ...(!performsAll && { performedBy: user.id }),
        ...(performsAll &&
          !procedures && { performerType: PerformerType.TECHNICIAN }),
        OR: [
          {
            progress: { in: ['ORDERED', 'IN_PROGRESS', 'AWAITING_APPROVAL'] },
            createdAt: { gte: new Date(today.getTime() - WORK_DAYS * DAY_MS) },
          },
          { completedAt: { gte: new Date(today.getTime() - DAY_MS / 2) } },
          { alert: { acknowledgedAt: null } },
        ],
      },
      select: orderRow,
      orderBy: { createdAt: 'asc' },
    });
    const names = await this.reader.names(
      orders.flatMap((o) => [o.resultById, o.approvedById, o.orderedBy]),
    );
    return orders
      .map(({ visit, note, ...order }) => {
        const { charges, ...rest } = visit!;
        const charge = charges.find((c) => c.refId === order.id);
        return {
          ...order,
          orderNote: note,
          visit: rest,
          isPaid: !charge || charge.status === 'PAID',
          orderedByName: names.get(order.orderedBy) ?? null,
          resultBy: names.get(order.resultById ?? '') ?? null,
          approvedBy: names.get(order.approvedById ?? '') ?? null,
        };
      })
      .sort((a, b) => Number(b.visit.urgent) - Number(a.visit.urgent));
  }

  /** Who has to pay or gets money back, whatever day they came. */
  async cashier() {
    const today = getClinicTodayUtc();
    const visits = await this.prisma.visit.findMany({
      where: {
        OR: [
          { charges: { some: { status: { in: ['UNPAID', 'OWED'] } } } },
          { charges: { some: { refundDue: true } } },
        ],
        visitDate: { gte: new Date(today.getTime() - WORK_DAYS * DAY_MS) },
      },
      select: {
        ...boardRow,
        discountRequests: {
          where: { status: 'PENDING' },
          select: { id: true, percent: true },
        },
      },
      orderBy: { arrivedAt: 'asc' },
    });
    return visits.map(({ discountRequests, ...visit }) => ({
      ...toLine(visit),
      discountRequests,
    }));
  }

  /** Signed prescriptions that wait, and what left the shelf today. */
  async pharmacy() {
    const today = getClinicTodayUtc();
    const visits = await this.prisma.visit.findMany({
      where: {
        medicalRecord: { prescription: { signedAt: { not: null } } },
        OR: [
          {
            medicalRecord: {
              prescription: { dispenseStatus: { in: ['WAITING', 'READY'] } },
            },
            visitDate: { gte: new Date(today.getTime() - WORK_DAYS * DAY_MS) },
          },
          { visitDate: today },
        ],
      },
      select: {
        id: true,
        code: true,
        status: true,
        urgent: true,
        visitDate: true,
        signedAt: true,
        doctor: person,
        patientProfile: patient,
        charges: {
          where: { kind: 'MEDICINE' },
          select: { refId: true, status: true },
        },
        medicineQuestions: { orderBy: { createdAt: 'asc' } },
        medicalRecord: {
          select: {
            weightKg: true,
            prescription: {
              include: {
                items: {
                  orderBy: { sortOrder: 'asc' },
                  include: {
                    dispensed: {
                      where: { kind: 'DISPENSED' },
                      select: {
                        quantity: true,
                        batch: { select: { lot: true, expiry: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { signedAt: 'asc' },
    });
    return visits.map(({ charges, medicalRecord, ...visit }) => ({
      ...visit,
      prescription: medicalRecord!.prescription!,
      isPaid: charges.every(
        (c) => c.status === 'PAID' || c.status === 'DROPPED',
      ),
    }));
  }

  /** Which batches would be handed out for each medicine. */
  usable(medicineIds: string[]) {
    return this.prisma.medicineBatch.findMany({
      where: { medicineId: { in: medicineIds }, ...usableBatches() },
      select: {
        id: true,
        medicineId: true,
        lot: true,
        expiry: true,
        quantity: true,
      },
      orderBy: { expiry: { sort: 'asc', nulls: 'first' } },
    });
  }
}
