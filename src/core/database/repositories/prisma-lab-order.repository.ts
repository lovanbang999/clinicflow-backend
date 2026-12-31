import { Injectable } from '@nestjs/common';
import { isForPatient } from 'src/core/patients/result-rules';
import {
  ILabOrderRepository,
  LabFileOwner,
} from '../interfaces/lab-order.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

/** Tests, which are service orders done by a technician. See old-orders.ts. */
@Injectable()
export class PrismaLabOrderRepository implements ILabOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findLabFileOwner(fileName: string): Promise<LabFileOwner | null> {
    const order = await this.prisma.visitServiceOrder.findFirst({
      where: {
        OR: [
          { resultFileUrl: { contains: fileName } },
          { files: { has: fileName } },
          { files: { has: `/lab-files/${fileName}` } },
        ],
      },
      select: {
        patientProfileId: true,
        progress: true,
        explanation: true,
        alert: { select: { id: true } },
        medicalRecord: { select: { doctorId: true, signedAt: true } },
      },
    });
    return (
      order && {
        patientProfileId: order.patientProfileId,
        doctorId: order.medicalRecord.doctorId,
        isForPatient: isForPatient(order, order.medicalRecord.signedAt),
      }
    );
  }
}
