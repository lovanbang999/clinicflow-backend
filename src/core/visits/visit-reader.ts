import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma/prisma.service';
import { compareInQueue } from './visit-queue';
import { unusualOn } from './vitals-check';
import { clinicDateTime } from 'src/common/utils/date.util';

const person = { select: { id: true, fullName: true } } as const;

const detailRows = {
  doctor: person,
  currentDoctor: person,
  booking: {
    select: {
      id: true,
      bookingCode: true,
      startTime: true,
      patientNotes: true,
    },
  },
  patientProfile: {
    select: {
      id: true,
      patientCode: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      phone: true,
      address: true,
      nationalId: true,
      occupation: true,
      ethnicity: true,
      familyHistory: true,
      nationality: true,
      relatives: true,
      allergyStatus: true,
      allergiesAskedAt: true,
      allergyList: { orderBy: { createdAt: 'asc' } },
    },
  },
  doctors: { include: { doctor: person }, orderBy: { createdAt: 'asc' } },
  orders: {
    include: {
      performer: person,
      values: { orderBy: { sortOrder: 'asc' } },
      alert: true,
      procedure: { include: { medicines: true } },
      service: {
        select: {
          isProcedure: true,
          needsSample: true,
          radiation: true,
          usesMedicine: true,
          invasive: true,
          observeMinutes: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
  discountRequests: { orderBy: { createdAt: 'asc' } },
  diseaseReports: { orderBy: { detectedAt: 'asc' } },
  medicineQuestions: { orderBy: { createdAt: 'asc' } },
  charges: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  receipts: {
    include: {
      lines: true,
      createdBy: person,
      _count: { select: { prints: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
  medicalRecord: {
    include: {
      prescription: {
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      },
      snapshot: { select: { hash: true, signedAt: true, signedById: true } },
      addenda: { orderBy: { signedAt: 'asc' } },
      // Every version: a replaced one stays readable
      allPrescriptions: {
        where: { replacedBy: { isNot: null } },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  },
} as const satisfies Prisma.VisitInclude;

/** Reading visits. Nothing here changes them, see VisitStore. */
@Injectable()
export class VisitReader {
  constructor(private readonly prisma: PrismaService) {}

  async detail(visitId: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      include: detailRows,
    });
    if (!visit) return null;
    return {
      ...visit,
      unusualVitals: unusualOn(visit.medicalRecord ?? {}, visit),
      orders: visit.orders.map(({ note, ...order }) => ({
        ...order,
        orderNote: note,
      })),
      // `notes` means too many things for the filter of data-classes.ts
      doctors: visit.doctors.map(({ notes, question, ...doctor }) => ({
        ...doctor,
        referralQuestion: question,
        opinion: notes,
      })),
    };
  }

  /** Who takes part, to decide who may read or change the visit. */
  people(visitId: string) {
    return this.prisma.visit.findUnique({
      where: { id: visitId },
      select: {
        id: true,
        bookingId: true,
        patientProfileId: true,
        doctorId: true,
        currentDoctorId: true,
        doctors: {
          where: { status: { not: 'CANCELLED' } },
          select: { doctorId: true },
        },
      },
    });
  }

  visitOfOrder(orderId: string) {
    return this.prisma.visitServiceOrder.findUnique({
      where: { id: orderId },
      select: {
        visitId: true,
        progress: true,
        explanation: true,
        alert: { select: { id: true } },
      },
    });
  }

  /** Everybody who is here on a day, in the order they are called. */
  async waiting(day: Date, doctorId?: string) {
    const visits = await this.prisma.visit.findMany({
      where: {
        visitDate: day,
        status: { in: ['OPEN', 'CLINICALLY_FINISHED'] },
        ...(doctorId && { currentDoctorId: doctorId }),
      },
      select: {
        id: true,
        code: true,
        bookingId: true,
        doctorId: true,
        currentDoctorId: true,
        status: true,
        station: true,
        stationSince: true,
        urgent: true,
        priorityReason: true,
        pausedAt: true,
        missedCalls: true,
        directService: true,
        arrivedAt: true,
        visitDate: true,
        booking: { select: { startTime: true } },
        currentDoctor: person,
        patientProfile: {
          select: {
            id: true,
            patientCode: true,
            fullName: true,
            dateOfBirth: true,
            gender: true,
          },
        },
        orders: {
          where: { progress: { notIn: ['NOT_DONE', 'SEEN', 'APPROVED'] } },
          select: { service: { select: { preparationNotes: true } } },
        },
      },
    });
    const now = new Date();
    const placed = visits.map(({ orders, booking, ...visit }) => ({
      visit,
      place: {
        ...visit,
        paused: visit.pausedAt !== null,
        fasting: orders.some((o) => !!o.service?.preparationNotes),
        since: visit.stationSince,
        dueAt: booking?.startTime
          ? clinicDateTime(visit.visitDate, booking.startTime)
          : null,
      },
    }));
    return placed
      .sort((a, b) => compareInQueue(a.place, b.place, now))
      .map(({ visit, place }) => ({
        ...visit,
        scheduledTime: place.dueAt,
        fasting: place.fasting,
      }));
  }

  async receipt(id: string) {
    const receipt = await this.prisma.receipt.findUnique({
      where: { id },
      include: {
        lines: true,
        createdBy: person,
        _count: { select: { prints: true } },
        visit: {
          select: {
            id: true,
            code: true,
            patientProfile: { select: { fullName: true, patientCode: true } },
          },
        },
      },
    });
    if (!receipt) return null;
    const originals =
      receipt.kind === 'REFUND'
        ? await this.prisma.receipt.findMany({
            where: {
              kind: 'PAYMENT',
              lines: {
                some: {
                  chargeId: { in: receipt.lines.map((l) => l.chargeId) },
                },
              },
            },
            select: { number: true },
          })
        : [];
    return { ...receipt, originalNumbers: originals.map((r) => r.number) };
  }

  /** Every print is counted, for the note on the second one. */
  async logPrint(receiptId: string, byId: string): Promise<void> {
    await this.prisma.receiptPrint.create({ data: { receiptId, byId } });
  }

  async discountRequests() {
    const requests = await this.prisma.discountRequest.findMany({
      where: { status: 'PENDING' },
      include: {
        visit: {
          select: {
            code: true,
            charges: {
              where: { status: 'UNPAID', kind: { not: 'MEDICINE' } },
              select: { listPrice: true },
            },
            patientProfile: { select: { fullName: true, patientCode: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    const names = await this.names(requests.map((r) => r.requestedById));
    return requests.map(({ visit, ...request }) => ({
      ...request,
      requestedBy: names.get(request.requestedById) ?? null,
      visitCode: visit.code,
      patientName: visit.patientProfile.fullName,
      patientCode: visit.patientProfile.patientCode,
      total: visit.charges.reduce((sum, c) => sum + c.listPrice, 0),
    }));
  }

  /** Names of colleagues, for columns that keep only an id. */
  async names(
    ids: (string | null | undefined)[],
  ): Promise<Map<string, string>> {
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids.filter((id) => !!id))] as string[] } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }

  /** What the notices after signing need. */
  signed(visitId: string) {
    return this.prisma.visit.findUnique({
      where: { id: visitId },
      select: {
        bookingId: true,
        visitDate: true,
        patientProfileId: true,
        patientProfile: { select: { fullName: true } },
        medicalRecord: {
          select: {
            signedAt: true,
            diagnosisName: true,
            prescription: { select: { id: true } },
          },
        },
      },
    });
  }
}
