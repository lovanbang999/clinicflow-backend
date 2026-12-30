import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma/prisma.service';
import { compareInQueue } from './visit-queue';
import { clinicDateTime } from 'src/common/utils/date.util';

const person = { select: { id: true, fullName: true } } as const;

const detailRows = {
  booking: { select: { id: true, bookingCode: true, startTime: true } },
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
      allergyStatus: true,
      allergiesAskedAt: true,
      allergyList: { orderBy: { createdAt: 'asc' } },
    },
  },
  doctors: { include: { doctor: person }, orderBy: { createdAt: 'asc' } },
  orders: { include: { performer: person }, orderBy: { createdAt: 'asc' } },
  charges: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  receipts: {
    include: { lines: true, createdBy: person },
    orderBy: { createdAt: 'asc' },
  },
  medicalRecord: {
    include: {
      prescription: {
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      },
      snapshot: { select: { hash: true, signedAt: true, signedById: true } },
      addenda: { orderBy: { signedAt: 'asc' } },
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
      select: { visitId: true },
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

  receipt(id: string) {
    return this.prisma.receipt.findUnique({
      where: { id },
      include: {
        lines: true,
        createdBy: person,
        visit: {
          select: {
            id: true,
            code: true,
            patientProfile: { select: { fullName: true, patientCode: true } },
          },
        },
      },
    });
  }

  /** What the notices after signing need. */
  signed(visitId: string) {
    return this.prisma.visit.findUnique({
      where: { id: visitId },
      select: {
        bookingId: true,
        patientProfile: { select: { fullName: true } },
        medicalRecord: {
          select: {
            diagnosisName: true,
            prescription: { select: { id: true } },
          },
        },
      },
    });
  }
}
