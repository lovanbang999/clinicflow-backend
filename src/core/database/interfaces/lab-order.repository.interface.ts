import { LabOrder, Prisma } from '@prisma/client';

export const I_LAB_ORDER_REPOSITORY = 'ILabOrderRepository';

export interface LabFileOwner {
  patientProfileId: string;
  doctorId: string;
  /** Published, see result-rules.ts. */
  isForPatient: boolean;
}

export interface ILabOrderRepository {
  // Visit Service Order
  // Prescription
  // ICD10 Code
  // Medicine
  // Custom methods to prevent Prisma leakage in BillingService
  findPendingLabOrdersForBilling(bookingId: string): Promise<LabOrder[]>;

  // Lab Orders business methods
  createLabOrder(
    bookingId: string,
    doctorId: string,
    dto: {
      testDescription?: string;
      serviceId?: string;
      assignedTechnicianId?: string;
    },
  ): Promise<LabOrder>;
  findLabOrdersByBookingId(bookingId: string): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        result: true;
        service: {
          select: {
            id: true;
            name: true;
            labFormType: true;
          };
        };
        invoiceItem: {
          include: {
            invoice: {
              select: { id: true; invoiceNumber: true; status: true };
            };
          };
        };
      };
    }>[]
  >;
  findPendingLabOrders(): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        booking: {
          select: {
            bookingCode: true;
            doctor: { select: { fullName: true } };
            patientProfile: {
              select: {
                fullName: true;
                patientCode: true;
                gender: true;
                dateOfBirth: true;
              };
            };
          };
        };
      };
    }>[]
  >;
  findLabOrderWithRelations(id: string): Promise<Prisma.LabOrderGetPayload<{
    include: {
      result: true;
      medicalRecord: {
        select: {
          bloodPressure: true;
          heartRate: true;
          temperature: true;
          spO2: true;
          weightKg: true;
          heightCm: true;
          bmi: true;
          chiefComplaint: true;
          clinicalFindings: true;
          doctorNotes: true;
          allergies: true;
          diagnosisName: true;
        };
      };
      service: {
        select: {
          id: true;
          name: true;
          labFormType: true;
        };
      };
      booking: {
        select: {
          id: true;
          bookingCode: true;
          doctorId: true;
          patientProfileId: true;
          doctor: {
            select: {
              fullName: true;
              doctorProfile: { select: { specialties: true } };
            };
          };
          patientProfile: {
            select: {
              fullName: true;
              patientCode: true;
              gender: true;
              dateOfBirth: true;
            };
          };
        };
      };
    };
  }> | null>;
  findRecentCompletedLabOrders(
    patientProfileId: string,
    excludeOrderId: string,
    testName: string,
    serviceId?: string,
  ): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        result: true;
        assignedTechnician: { select: { fullName: true } };
      };
    }>[]
  >;
  findReadyToPerformLabOrders(
    technicianId?: string,
    technicianCategoryIds?: string[],
    hasSpecializations?: boolean,
    isAdminOrReceptionist?: boolean,
  ): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        service: {
          select: {
            id: true;
            name: true;
            labFormType: true;
            categoryId: true;
          };
        };
        booking: {
          select: {
            bookingCode: true;
            doctor: { select: { fullName: true } };
            patientProfile: {
              select: {
                fullName: true;
                patientCode: true;
                gender: true;
                dateOfBirth: true;
              };
            };
          };
        };
        assignedTechnician: {
          select: { id: true; fullName: true; avatar: true };
        };
      };
    }>[]
  >;
  getTechnicianStats(
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<{ pending: number; inProgress: number; completedToday: number }>;
  findTechnicianHistoryPaginated(params: {
    userId?: string;
    isTechnician: boolean;
    startDate?: Date;
    endDate?: Date;
    categoryId?: string;
    labFormType?: string;
    search?: string;
    skip: number;
    take: number;
  }): Promise<
    [
      Prisma.LabOrderGetPayload<{
        include: {
          result: true;
          service: {
            select: {
              id: true;
              name: true;
              labFormType: true;
              categoryId: true;
            };
          };
          booking: {
            select: {
              bookingCode: true;
              doctor: {
                select: {
                  fullName: true;
                  doctorProfile: { select: { specialties: true } };
                };
              };
              patientProfile: {
                select: {
                  fullName: true;
                  patientCode: true;
                  gender: true;
                  dateOfBirth: true;
                };
              };
            };
          };
        };
      }>[],
      number,
    ]
  >;
  uploadLabResultTransaction(
    labOrderId: string,
    resultAuthorId: string,
    dto: {
      resultText?: string;
      resultFileUrl?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
    },
  ): Promise<LabOrder>;
  updateLabOrderStatus(
    labOrderId: string,
    status: string,
    actorId: string,
  ): Promise<LabOrder>;
  /** Patient and doctor of the result a stored file is attached to, if any. */
  findLabFileOwner(fileName: string): Promise<LabFileOwner | null>;
  findLabOrderForDeletion(id: string): Promise<Prisma.LabOrderGetPayload<{
    include: {
      invoiceItem: {
        include: {
          invoice: {
            select: { id: true; status: true };
          };
        };
      };
    };
  }> | null>;
  withdrawLabOrder(id: string, actorId: string): Promise<void>;
}
