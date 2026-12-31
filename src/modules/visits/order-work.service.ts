import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CriticalAlert, StaffRole } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitOrders } from 'src/core/visits/visit-orders';
import { VisitReader } from 'src/core/visits/visit-reader';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import {
  AcknowledgeDto,
  CalledDto,
  EndObservationDto,
  ProcedureDto,
  RedoOrderDto,
  ResultDto,
  SendOutDto,
} from './dto/order-work.dto';
import { VisitNoticesService } from './visit-notices.service';

/** Nobody answered a dangerous result in this time: the clinical lead is told. */
const ESCALATE_AFTER_MS = 10 * 60_000;

/** The laboratory, the X-ray room and the procedure room. */
@Injectable()
export class OrderWorkService {
  private readonly logger = new Logger(OrderWorkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: VisitOrders,
    private readonly reader: VisitReader,
    private readonly notices: VisitNoticesService,
    private readonly notifications: NotificationsService,
  ) {}

  async takeSample(orderId: string, user: AuthUser) {
    const { sampleCode } = await this.orders.takeSample(orderId, user.id);
    await this.changed(orderId);
    return { orderId, sampleCode };
  }

  async start(orderId: string, user: AuthUser) {
    await this.orders.start(orderId, user.id);
    return this.changed(orderId);
  }

  async sendOut(orderId: string, dto: SendOutDto, user: AuthUser) {
    await this.orders.sendOut(orderId, user.id, dto);
    return this.changed(orderId);
  }

  async saveResult(orderId: string, dto: ResultDto, user: AuthUser) {
    const { files, ...result } = dto;
    if (!dto.values?.length && !dto.resultText && !files?.length) {
      throw new ApiException(
        'RESULT.EMPTY',
        'Enter the result first',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const saved = await this.orders.saveResult(orderId, user.id, {
      ...result,
      ...(files && { files, resultFileUrl: files[0] ?? undefined }),
    });
    if (saved.alert) await this.tellDoctor(saved.alert);
    if (saved.forDoctor) await this.resultsReady(orderId);
    return { ...(await this.changed(orderId)), critical: !!saved.alert };
  }

  async approve(orderId: string, user: AuthUser) {
    await this.orders.approve(orderId, user.id);
    await this.resultsReady(orderId);
    await this.notices.resultForPatient(orderId);
    return this.changed(orderId);
  }

  async redo(orderId: string, dto: RedoOrderDto, user: AuthUser) {
    await this.orders.redo(orderId, user.id, dto);
    return this.changed(orderId);
  }

  async called(orderId: string, dto: CalledDto, user: AuthUser) {
    await this.orders.called(orderId, user.id, dto);
    return this.changed(orderId);
  }

  async acknowledge(orderId: string, dto: AcknowledgeDto, user: AuthUser) {
    const { doctors } = await this.visitOf(orderId);
    const isLead = user.permissions.includes('emr.read.all');
    if (!isLead && !doctors.some((d) => d.doctorId === user.id)) {
      throw new ApiException(
        'VISIT.OTHER_DOCTOR',
        'This doctor does not take part in the visit',
        HttpStatus.FORBIDDEN,
      );
    }
    await this.orders.acknowledge(orderId, user.id, dto);
    return this.changed(orderId);
  }

  // ── Procedures ─────────────────────────────────────────────────────────

  async doProcedure(orderId: string, dto: ProcedureDto, user: AuthUser) {
    const { identityChecked, ...input } = dto;
    if (!identityChecked) {
      throw new ApiException(
        'PROCEDURE.IDENTITY_FIRST',
        'Compare the name and date of birth first',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    await this.orders.doProcedure(orderId, user.id, input);
    return this.changed(orderId);
  }

  async endObservation(
    orderId: string,
    dto: EndObservationDto,
    user: AuthUser,
  ) {
    const { alert } = await this.orders.endObservation(orderId, user.id, dto);
    if (alert) await this.tellDoctor(alert);
    return this.changed(orderId);
  }

  async explain(orderId: string, explanation: string, user: AuthUser) {
    const { doctors } = await this.visitOf(orderId);
    if (!doctors.some((d) => d.doctorId === user.id)) {
      throw new ApiException(
        'VISIT.OTHER_DOCTOR',
        'This doctor does not take part in the visit',
        HttpStatus.FORBIDDEN,
      );
    }
    await this.orders.explain(orderId, explanation);
    await this.notices.resultForPatient(orderId);
    return this.changed(orderId);
  }

  // ── Dangerous results nobody answered ──────────────────────────────────

  @Cron(CronExpression.EVERY_MINUTE)
  async escalate(now = new Date()): Promise<number> {
    const late = await this.prisma.criticalAlert.findMany({
      where: {
        acknowledgedAt: null,
        escalatedAt: null,
        raisedAt: { lte: new Date(now.getTime() - ESCALATE_AFTER_MS) },
      },
    });
    let told = 0;
    for (const alert of late) {
      // Two servers may run this: only one of them gets the row
      const { count } = await this.prisma.criticalAlert.updateMany({
        where: { id: alert.id, escalatedAt: null, acknowledgedAt: null },
        data: { escalatedAt: now },
      });
      if (count === 0) continue;
      told += 1;
      await this.quietly(async () =>
        this.notifications.notifyRole({
          role: StaffRole.CLINICAL_LEAD,
          code: 'RESULT_ESCALATED',
          params: await this.names(alert),
          type: 'SYSTEM',
          metadata: { visitId: alert.visitId, orderId: alert.orderId },
        }),
      );
    }
    return told;
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private tellDoctor(alert: CriticalAlert): Promise<void> {
    return this.quietly(async () =>
      this.notifications.createInAppNotification({
        userId: alert.doctorId,
        code: 'RESULT_CRITICAL',
        params: await this.names(alert),
        type: 'SYSTEM',
        metadata: { visitId: alert.visitId, orderId: alert.orderId },
      }),
    );
  }

  private async names({ visitId, orderId }: CriticalAlert) {
    const [visit, order] = await Promise.all([
      this.prisma.visit.findUniqueOrThrow({
        where: { id: visitId },
        select: { patientProfile: { select: { fullName: true } } },
      }),
      this.prisma.visitServiceOrder.findUniqueOrThrow({
        where: { id: orderId },
        select: { serviceName: true },
      }),
    ]);
    return {
      patientName: visit.patientProfile.fullName,
      serviceName: order.serviceName,
    };
  }

  private async resultsReady(orderId: string): Promise<void> {
    const visit = await this.visitOf(orderId);
    if (visit.station !== 'AWAITING_CONCLUSION' && visit.status === 'OPEN') {
      return;
    }
    await this.quietly(() =>
      this.notifications.createInAppNotification({
        userId: visit.currentDoctorId,
        code: 'RESULTS_READY_DOCTOR',
        params: { patientName: visit.patientProfile.fullName },
        type: 'SYSTEM',
        metadata: { visitId: visit.id },
      }),
    );
  }

  /** The work is saved. A message that cannot be sent must not undo that. */
  private async quietly(send: () => Promise<unknown>): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.error(
        'A notice about an order was not sent',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async changed(orderId: string) {
    const visit = await this.visitOf(orderId);
    this.notices.moved(visit.id, [visit.doctorId, visit.currentDoctorId]);
    return { orderId, visitId: visit.id };
  }

  private async visitOf(orderId: string) {
    const order = await this.reader.visitOfOrder(orderId);
    if (!order?.visitId) {
      throw new ApiException(
        'EMR.ORDER_NOT_FOUND',
        'Service order not found',
        HttpStatus.NOT_FOUND,
      );
    }
    return this.prisma.visit.findUniqueOrThrow({
      where: { id: order.visitId },
      select: {
        id: true,
        status: true,
        station: true,
        doctorId: true,
        currentDoctorId: true,
        doctors: {
          where: { status: { not: 'CANCELLED' } },
          select: { doctorId: true },
        },
        patientProfile: { select: { fullName: true } },
      },
    });
  }
}
