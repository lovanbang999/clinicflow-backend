import { Injectable } from '@nestjs/common';
import { IVisitServiceOrderRepository } from '../interfaces/visit-service-order.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrismaVisitServiceOrderRepository implements IVisitServiceOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  // Visit Service Order

  async hasAccessToVisitServiceOrder(
    bookingId: string,
    performedByUserId: string,
  ): Promise<boolean> {
    const vso = await this.prisma.visitServiceOrder.findFirst({
      where: {
        medicalRecord: { bookingId },
        performedBy: performedByUserId,
        status: { in: ['PAID', 'IN_PROGRESS'] },
      },
    });
    return !!vso;
  }
}
