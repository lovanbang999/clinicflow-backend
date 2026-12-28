import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { CompleteServiceOrderDto } from './dto/complete-service-order.dto';

@Injectable()
export class VisitServiceOrdersService {
  private readonly logger = new Logger(VisitServiceOrdersService.name);

  constructor(
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    private readonly notificationsService: NotificationsService,
  ) {}

  // KTV Worklist — list service orders assigned to perform
  async getWorklist(
    technicianId: string,
    status?: ServiceOrderStatus,
  ): Promise<VisitServiceOrderWorklistItem[]> {
    const orders =
      await this.visitServiceOrderRepository.findVisitServiceOrdersWorklist(
        status,
      );
    return orders;
  }

  // KTV starts a service order
  async startOrder(
    orderId: string,
    technicianId: string,
  ): Promise<VisitServiceOrder> {
    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(orderId);
    if (!order) throw new NotFoundException('Service order not found');
    if (order.status !== ServiceOrderStatus.PENDING)
      throw new ConflictException(`Order is already ${order.status}`);

    const updated =
      await this.visitServiceOrderRepository.startVisitServiceOrder(
        orderId,
        technicianId,
      );

    this.logger.log(
      `Technician ${technicianId} started service order ${orderId} successfully`,
    );

    return updated;
  }

  // KTV completes a service order + auto-advance MedicalRecord step
  async completeOrder(
    orderId: string,
    dto: CompleteServiceOrderDto,
    technicianId: string,
  ): Promise<VisitServiceOrder> {
    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(orderId);
    if (!order) throw new NotFoundException('Service order not found');
    if (order.status === ServiceOrderStatus.COMPLETED)
      throw new ConflictException('Order already completed');
    if (order.status === ServiceOrderStatus.CANCELLED)
      throw new BadRequestException('Cannot complete a cancelled order');

    const result =
      await this.visitServiceOrderRepository.completeVisitServiceOrderTransaction(
        orderId,
        technicianId,
        {
          ...dto,
          findings: dto.findings as Prisma.InputJsonValue,
        },
      );

    this.logger.log(
      `Technician ${technicianId} completed service order ${orderId} successfully`,
    );

    if (result.advanced && result.record?.booking?.doctorId) {
      // Do not await, fire and forget to not block transaction
      this.notificationsService
        .createInAppNotification({
          userId: result.record.booking.doctorId,
          title: 'Kết quả CLS đã có',
          content: `Bệnh nhân ${result.record.booking.patientProfile?.fullName ?? '...'} đã hoàn tất các chỉ định cận lâm sàng. Bạn có thể chẩn đoán ngay.`,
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
    user: { id: string; role: string },
  ): Promise<VisitServiceOrderDetail> {
    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderDetailById(
        orderId,
      );
    if (!order) throw new NotFoundException('Service order not found');
    if (user.role === 'DOCTOR' && !(await this.canDoctorView(order, user.id))) {
      throw new ForbiddenException('You are not allowed to view this order');
    }
    return order;
  }

  /** Same rule as lab orders, plus the doctors who ordered or perform it. */
  private async canDoctorView(
    order: VisitServiceOrderDetail,
    doctorId: string,
  ): Promise<boolean> {
    const involved = [
      order.medicalRecord?.booking?.doctor?.id,
      order.orderedBy,
      order.performedBy,
    ];
    return (
      involved.includes(doctorId) ||
      this.bookingRepository.hasTreatmentRelationship(
        doctorId,
        order.patientProfileId,
      )
    );
  }
}
