import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  AccountType,
  BookingSource,
  BookingStatus,
  Prisma,
  RequestStatus,
  StaffRole,
} from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { FASTING_UNTIL, mayStartAt } from 'src/core/patients/fasting';
import { OrderInput, VisitStore } from 'src/core/visits/visit-store';
import { toOrderInput } from 'src/core/visits/visit-orders';
import { BookingsService } from 'src/modules/bookings/bookings.service';
import { BookingCreationService } from 'src/modules/bookings/services/booking-creation.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { VisitNoticesService } from 'src/modules/visits/visit-notices.service';
import { DecisionDto, NewRequestDto } from './dto/appointment.dto';

const requestRow = {
  items: { orderBy: { name: 'asc' } },
  booking: {
    select: {
      id: true,
      bookingCode: true,
      bookingDate: true,
      startTime: true,
      doctorId: true,
      status: true,
      doctor: { select: { id: true, fullName: true } },
      // No allergies: the front desk has no reason to know them
      patientProfile: {
        select: {
          id: true,
          patientCode: true,
          fullName: true,
          dateOfBirth: true,
          gender: true,
          phone: true,
          userId: true,
        },
      },
      visit: { select: { id: true, status: true, station: true } },
      bookedByUser: { select: { id: true, accountType: true } },
    },
  },
} as const satisfies Prisma.ServiceRequestInclude;

type RequestRow = Prisma.ServiceRequestGetPayload<{
  include: typeof requestRow;
}>;

/** Services patients ask for on the website. Nothing is paid before a doctor agrees. */
@Injectable()
export class RequestsService {
  private readonly logger = new Logger(RequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
    private readonly creation: BookingCreationService,
    private readonly bookings: BookingsService,
    private readonly notifications: NotificationsService,
    private readonly notices: VisitNoticesService,
  ) {}

  // ── The patient ────────────────────────────────────────────────────────

  async create(dto: NewRequestDto, user: AuthUser) {
    const serviceIds = [...new Set(dto.serviceIds)];
    const services = await this.prisma.service.findMany({
      where: { id: { in: serviceIds }, isActive: true },
    });
    if (services.length !== serviceIds.length) this.refuseService();
    const xray = services.find((s) => s.radiation);
    if (xray) {
      throw new ApiException(
        'REQUEST.NO_XRAY',
        'A doctor has to order X-rays',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The request was not sent',
        { service: xray.name },
      );
    }
    if (
      services.some(
        (s) => !s.bookableOnline || s.performerType !== 'TECHNICIAN',
      )
    ) {
      this.refuseService();
    }
    if (!mayStartAt(dto.startTime, services, dto.hasDiabetes ?? false)) {
      throw new ApiException(
        'REQUEST.MORNING_ONLY',
        'Tests on an empty stomach are done in the morning',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The request was not sent',
        { time: FASTING_UNTIL },
      );
    }
    const profile = await this.prisma.patientProfile.findUnique({
      where: dto.patientProfileId
        ? { id: dto.patientProfileId }
        : { userId: user.id },
      select: { id: true, fullName: true },
    });
    if (!profile) this.refuseMissing();
    const booking = await this.creation.create(
      {
        patientProfileId: profile.id,
        doctorId: dto.doctorId,
        bookingDate: dto.date,
        startTime: dto.startTime,
        source: BookingSource.ONLINE,
      },
      user.id,
    );
    const request = await this.prisma.serviceRequest.create({
      data: {
        bookingId: booking.id,
        patientProfileId: profile.id,
        hasSymptoms: dto.hasSymptoms,
        mayBePregnant: dto.mayBePregnant,
        hasDiabetes: dto.hasDiabetes,
        note: dto.note,
        items: {
          create: services.map((s) => ({
            serviceId: s.id,
            name: s.name,
            price: Math.round(Number(s.price)),
          })),
        },
      },
      include: requestRow,
    });
    await this.quietly(() =>
      this.notifications.notifyRole({
        role: StaffRole.RECEPTIONIST,
        code: 'REQUEST_NEW',
        params: { patientName: profile.fullName, count: services.length },
        type: 'SYSTEM',
        metadata: { requestId: request.id },
      }),
    );
    return this.shown(request);
  }

  // ── The front desk ─────────────────────────────────────────────────────

  async list(status?: RequestStatus) {
    const requests = await this.prisma.serviceRequest.findMany({
      where: status ? { status } : {},
      include: requestRow,
      orderBy: [{ booking: { bookingDate: 'desc' } }, { createdAt: 'asc' }],
      take: 200,
    });
    return requests.map((r) => this.shown(r));
  }

  /** Holds the time. What is done is up to the doctor. */
  async confirm(id: string, callNote: string | undefined, user: AuthUser) {
    const request = await this.find(id);
    if (this.callReasons(request).length > 0 && !callNote) {
      throw new ApiException(
        'REQUEST.CALL_FIRST',
        'Call the patient first and write down what they said',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    await this.leaveWaiting(id, {
      status: 'CONFIRMED',
      callNote,
      confirmedAt: new Date(),
      confirmedById: user.id,
    });
    const { booking } = request;
    if (booking.status === BookingStatus.PENDING) {
      await this.bookings.updateStatus(
        booking.id,
        { status: BookingStatus.CONFIRMED, reason: 'Request confirmed' },
        user.id,
        user,
      );
    }
    await this.quietly(() =>
      this.notifications.createInAppNotification({
        userId: booking.doctorId,
        code: 'REQUEST_TO_REVIEW',
        params: {
          patientName: booking.patientProfile.fullName,
          count: request.items.length,
        },
        type: 'SYSTEM',
        metadata: { requestId: id },
      }),
    );
    await this.tellPatient(request, 'REQUEST_CONFIRMED', {
      date: booking.bookingDate.toISOString(),
      time: booking.startTime ?? '',
    });
    return this.shown(await this.find(id));
  }

  async decline(id: string, reason: string, user: AuthUser) {
    const request = await this.find(id);
    await this.leaveWaiting(id, { status: 'CANCELLED', cancelReason: reason }, [
      'WAITING',
      'CONFIRMED',
    ]);
    await this.prisma.serviceRequestItem.updateMany({
      where: { requestId: id, decision: 'WAITING' },
      data: { decision: 'CANCELLED' },
    });
    const { status, id: bookingId } = request.booking;
    if (status === 'PENDING' || status === 'CONFIRMED') {
      await this.bookings.cancelBooking(bookingId, user.id, reason, user);
    }
    await this.tellPatient(request, 'REQUEST_DECLINED', { reason });
    return this.shown(await this.find(id));
  }

  // ── The doctor ─────────────────────────────────────────────────────────

  async ofDoctor(doctorId: string) {
    const requests = await this.prisma.serviceRequest.findMany({
      where: {
        status: { in: ['CONFIRMED', 'REVIEWED'] },
        booking: { doctorId, appointment: { in: ['BOOKED', 'ARRIVED'] } },
      },
      include: requestRow,
      orderBy: { booking: { bookingDate: 'asc' } },
    });
    const waiting = requests.filter((r) => r.status === 'CONFIRMED');
    return waiting.map((r) => this.shown(r));
  }

  async ofVisit(visitId: string, user: AuthUser) {
    const request = await this.prisma.serviceRequest.findFirst({
      where: { booking: { visit: { id: visitId } } },
      include: requestRow,
    });
    if (!request) return null;
    await this.requireDoctor(request, user);
    return this.shown(request);
  }

  /** One decision for each service. A no, a change and a later need a reason. */
  async review(id: string, decisions: DecisionDto[], user: AuthUser) {
    const request = await this.find(id);
    await this.requireDoctor(request, user);
    if (request.status !== 'CONFIRMED' && request.status !== 'REVIEWED') {
      this.refuseState();
    }
    for (const { itemId, decision, reason, changedToServiceId } of decisions) {
      if (decision !== 'APPROVED' && !reason) {
        throw new ApiException(
          'REQUEST.REASON_NEEDED',
          'Tell the patient why',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const other = changedToServiceId
        ? await this.prisma.service.findFirst({
            where: { id: changedToServiceId, isActive: true },
          })
        : null;
      if (decision === 'CHANGED' && !other) this.refuseService();
      const { count } = await this.prisma.serviceRequestItem.updateMany({
        where: { id: itemId, requestId: id },
        data: {
          decision,
          reason: reason ?? null,
          changedToServiceId: other?.id ?? null,
          changedToName: other?.name ?? null,
          decidedById: user.id,
          decidedAt: new Date(),
        },
      });
      if (count === 0) this.refuseMissing();
    }
    const left = await this.prisma.serviceRequestItem.count({
      where: { requestId: id, decision: 'WAITING' },
    });
    if (left === 0 && request.status === 'CONFIRMED') {
      await this.prisma.serviceRequest.update({
        where: { id },
        data: { status: 'REVIEWED' },
      });
      await this.tellPatient(request, 'REQUEST_REVIEWED', {});
    }
    return this.shown(await this.find(id));
  }

  /** The approved services become orders, once the doctor has the patient there. */
  async order(id: string, user: AuthUser) {
    const request = await this.find(id);
    await this.requireDoctor(request, user);
    const visitId = request.booking.visit?.id;
    if (!visitId) {
      throw new ApiException(
        'VISIT.NOT_ARRIVED',
        'The patient has not arrived yet',
        HttpStatus.CONFLICT,
      );
    }
    const agreed = request.items.filter(
      (i) => i.decision === 'APPROVED' || i.decision === 'CHANGED',
    );
    await this.store.transaction(async (tx) => {
      const { row } = await this.store.read(tx, visitId);
      const services = await tx.service.findMany({
        where: {
          id: { in: agreed.map((i) => i.changedToServiceId ?? i.serviceId) },
        },
      });
      const inputs = agreed.flatMap((item): OrderInput[] => {
        const serviceId = item.changedToServiceId ?? item.serviceId;
        const service = services.find((s) => s.id === serviceId);
        const isOrdered = row.orders.some(
          (o) => o.serviceId === serviceId && o.progress !== 'NOT_DONE',
        );
        if (!service || isOrdered) return [];
        return [
          {
            ...toOrderInput(service),
            // The price on the day of the request, unless something else is done
            ...(!item.changedToServiceId && { price: item.price }),
          },
        ];
      });
      if (inputs.length === 0) {
        throw new ApiException(
          'REQUEST.NOTHING_TO_ORDER',
          'Everything that was approved is ordered',
          HttpStatus.CONFLICT,
        );
      }
      await this.store.order(tx, visitId, user.id, inputs);
    });
    this.notices.moved(visitId, [request.booking.doctorId]);
    return this.shown(await this.find(id));
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  /** Why the desk has to phone before it confirms. */
  private callReasons(r: RequestRow): string[] {
    return [
      ...(r.hasSymptoms ? ['SYMPTOMS'] : []),
      ...(r.mayBePregnant ? ['PREGNANT'] : []),
      ...(r.hasDiabetes ? ['DIABETES'] : []),
    ];
  }

  private shown(request: RequestRow) {
    return { ...request, callReasons: this.callReasons(request) };
  }

  private async find(id: string): Promise<RequestRow> {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id },
      include: requestRow,
    });
    if (!request) this.refuseMissing();
    return request;
  }

  private async leaveWaiting(
    id: string,
    data: Prisma.ServiceRequestUpdateManyMutationInput,
    from: RequestStatus[] = ['WAITING'],
  ): Promise<void> {
    const { count } = await this.prisma.serviceRequest.updateMany({
      where: { id, status: { in: from } },
      data,
    });
    if (count === 0) this.refuseState();
  }

  /** The doctor of the appointment, or who takes part in the visit now. */
  private async requireDoctor(
    { booking }: RequestRow,
    user: AuthUser,
  ): Promise<void> {
    if (booking.doctorId === user.id) return;
    const takesPart = await this.prisma.visitDoctor.count({
      where: {
        doctorId: user.id,
        visit: { bookingId: booking.id },
        status: { not: 'CANCELLED' },
      },
    });
    if (takesPart > 0) return;
    throw new ApiException(
      'VISIT.OTHER_DOCTOR',
      'The patient asked for another doctor',
      HttpStatus.FORBIDDEN,
    );
  }

  private async tellPatient(
    { booking, id }: RequestRow,
    code: 'REQUEST_CONFIRMED' | 'REQUEST_DECLINED' | 'REQUEST_REVIEWED',
    params: Record<string, string>,
  ): Promise<void> {
    const { bookedByUser, patientProfile } = booking;
    // Whoever booked for a relative hears about it
    const userId =
      bookedByUser?.accountType === AccountType.PATIENT
        ? bookedByUser.id
        : patientProfile.userId;
    if (!userId) return;
    await this.quietly(() =>
      this.notifications.createInAppNotification({
        userId,
        code,
        params,
        type: 'SYSTEM',
        metadata: { requestId: id, bookingId: booking.id },
      }),
    );
  }

  private async quietly(send: () => Promise<unknown>): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.error(
        'A notice about a request was not sent',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private refuseState(): never {
    throw new ApiException(
      'REQUEST.HANDLED',
      'Somebody has already handled this request',
      HttpStatus.CONFLICT,
    );
  }

  private refuseMissing(): never {
    throw new ApiException(
      'REQUEST.NOT_FOUND',
      'Request not found',
      HttpStatus.NOT_FOUND,
    );
  }

  private refuseService(): never {
    throw new ApiException(
      'SERVICE.NOT_FOUND',
      'Service not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
