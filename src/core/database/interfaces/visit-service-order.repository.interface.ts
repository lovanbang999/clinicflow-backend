import { Prisma, VisitServiceOrder } from '@prisma/client';
import {
  AdvancedMedicalRecordWithBooking,
  DoctorSpecialistQueueItem,
  MedicalRecordDetail,
  VisitServiceOrderDetail,
  VisitServiceOrderWorklistItem,
} from '../types/prisma-payload.types';

export const I_VISIT_SERVICE_ORDER_REPOSITORY = 'IVisitServiceOrderRepository';

export interface IVisitServiceOrderRepository {
  // Visit Service Order
  hasAccessToVisitServiceOrder(
    bookingId: string,
    performedByUserId: string,
  ): Promise<boolean>;
  findPaidVsoPerformers(vsoIds: string[]): Promise<string[]>;
  startSpecialistExaminationTransaction(
    vsoId: string,
    bookingId: string | null,
    doctorId: string,
    prevBookingStatus?: string,
  ): Promise<VisitServiceOrder>;
  completeSpecialistExaminationTransaction(
    vsoId: string,
    dto: {
      resultText?: string;
      doctorNotes?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
      findings?: Prisma.InputJsonValue;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{
    updatedVso: VisitServiceOrder;
    advanced: boolean;
    record?: MedicalRecordDetail | null;
  }>;
  checkAndAdvanceToResultsReadyTransaction(
    medicalRecordId: string,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{ advanced: boolean; record?: MedicalRecordDetail | null }>;
  findVisitServiceOrderById(id: string): Promise<VisitServiceOrder | null>;
  deleteVisitServiceOrderById(id: string): Promise<VisitServiceOrder>;
  countVisitServiceOrdersByMedicalRecordId(
    medicalRecordId: string,
  ): Promise<number>;

  // Visit Service Orders business methods
  findVisitServiceOrdersWorklist(
    status?: string,
  ): Promise<VisitServiceOrderWorklistItem[]>;
  startVisitServiceOrder(
    orderId: string,
    technicianId: string,
  ): Promise<VisitServiceOrder>;
  completeVisitServiceOrderTransaction(
    orderId: string,
    technicianId: string,
    dto: {
      resultText?: string;
      findings?: Prisma.InputJsonValue;
      resultFileUrl?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
    },
  ): Promise<{
    completedOrder: VisitServiceOrder;
    advanced: boolean;
    record?: AdvancedMedicalRecordWithBooking | null;
  }>;
  findVisitServiceOrderDetailById(
    orderId: string,
  ): Promise<VisitServiceOrderDetail | null>;
  findDoctorSpecialistQueue(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorSpecialistQueueItem[]>;
}
