import { coded } from 'src/common/exceptions/coded';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  NotificationType,
  Prisma,
  ServiceOrderStatus,
  VisitServiceOrder,
} from '@prisma/client';
import {
  VisitServiceOrderDetail,
  VisitServiceOrderWorklistItem,
} from 'src/core/database/types/prisma-payload.types';

import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import { permissionsBesidesDoctor } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { CompleteServiceOrderDto } from './dto/complete-service-order.dto';

@Injectable()
export class VisitServiceOrdersService {
  private readonly logger = new Logger(VisitServiceOrdersService.name);

  constructor(
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    private readonly notificationsService: NotificationsService,
    private readonly patientAccess: PatientAccessService,
  ) {}

  // KTV Worklist — list service orders assigned to perform
  async getWorklist(
    user: AuthUser,
    status?: ServiceOrderStatus,
  ): Promise<VisitServiceOrderWorklistItem[]> {
    const orders =
      await this.visitServiceOrderRepository.findVisitServiceOrdersWorklist(
        status,
      );
    // Doctors without another role that handles orders see only their own
    return permissionsBesidesDoctor(user).includes('result.write')
      ? orders
      : orders.filter((order) =>
          [order.performedBy, order.orderedBy].includes(user.id),
        );
  }

  // KTV starts a service order
  async startOrder(
    orderId: string,
    user: AuthUser,
  ): Promise<VisitServiceOrder> {
    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(orderId);
    if (!order)
      throw new NotFoundException(
        coded('EMR.ORDER_NOT_FOUND', 'Service order not found'),
      );
    if (
      order.status !== ServiceOrderStatus.PENDING &&
      order.status !== ServiceOrderStatus.PAID
    )
      throw new ConflictException(
        coded('EMR.ORDER_FINISHED', `Order is already ${order.status}`),
      );
    await this.openForResult(order, user);

    const updated =
      await this.visitServiceOrderRepository.startVisitServiceOrder(
        orderId,
        user.id,
      );

    this.logger.log(
      `Technician ${user.id} started service order ${orderId} successfully`,
    );

    return updated;
  }

  // KTV completes a service order + auto-advance MedicalRecord step
  async completeOrder(
    orderId: string,
    dto: CompleteServiceOrderDto,
    user: AuthUser,
  ): Promise<VisitServiceOrder> {
    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(orderId);
    if (!order)
      throw new NotFoundException(
        coded('EMR.ORDER_NOT_FOUND', 'Service order not found'),
      );
    if (order.status === ServiceOrderStatus.COMPLETED)
      throw new ConflictException(
        coded('EMR.ORDER_FINISHED', 'Order already completed'),
      );
    if (order.status === ServiceOrderStatus.CANCELLED)
      throw new BadRequestException(
        coded('EMR.ORDER_CANCELLED', 'Cannot complete a cancelled order'),
      );
    await this.openForResult(order, user);

    const result =
      await this.visitServiceOrderRepository.completeVisitServiceOrder(
        orderId,
        user.id,
        {
          ...dto,
          findings: dto.findings as Prisma.InputJsonValue,
        },
      );

    this.logger.log(
      `Technician ${user.id} completed service order ${orderId} successfully`,
    );

    if (result.advanced && result.record?.booking?.doctorId) {
      // Do not await, fire and forget to not block transaction
      this.notificationsService
        .createInAppNotification({
          userId: result.record.booking.doctorId,
          code: 'RESULTS_READY_DOCTOR',
          params: {
            patientName: result.record.booking.patientProfile?.fullName,
          },
          type: NotificationType.LAB_RESULT_READY,
          metadata: {
            bookingId: result.record.bookingId,
            recordId: result.record.id,
          },
        })
        .catch((err) =>
          this.logger.error(
            'Failed to send notification for RESULTS_READY:',
            err instanceof Error ? err.stack : String(err),
          ),
        );
    }

    return result.completedOrder;
  }

  // Get detail of a single service order
  async getOrderDetail(
    orderId: string,
    user: AuthUser,
  ): Promise<VisitServiceOrderDetail> {
    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderDetailById(
        orderId,
      );
    if (!order)
      throw new NotFoundException(
        coded('EMR.ORDER_NOT_FOUND', 'Service order not found'),
      );
    return this.patientAccess.read(
      user,
      order.patientProfileId,
      ['order.read'],
      {
        action: 'RECORD_VIEW',
        entityType: 'VisitServiceOrder',
        entityId: orderId,
      },
      order,
    );
  }

  private openForResult(
    order: { id: string; patientProfileId: string },
    user: AuthUser,
  ) {
    return this.patientAccess.open(
      user,
      order.patientProfileId,
      ['result.write'],
      {
        action: 'RECORD_EDIT',
        entityType: 'VisitServiceOrder',
        entityId: order.id,
      },
    );
  }
}
