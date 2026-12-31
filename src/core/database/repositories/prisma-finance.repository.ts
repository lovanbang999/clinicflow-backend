import { Injectable } from '@nestjs/common';
import { InvoiceType } from '@prisma/client';
import {
  CreateFeeInvoiceInput,
  IFinanceRepository,
} from '../interfaces/finance.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrismaFinanceRepository implements IFinanceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createFeeInvoice({
    service,
    ...invoice
  }: CreateFeeInvoiceInput): Promise<void> {
    const total = service?.price ?? 0;
    await this.prisma.invoice.create({
      data: {
        ...invoice,
        invoiceType: InvoiceType.CONSULTATION,
        subtotal: total,
        totalAmount: total,
        items: {
          create: service
            ? [
                {
                  serviceId: service.id,
                  itemName: service.name,
                  unitPrice: total,
                  quantity: 1,
                  totalPrice: total,
                },
              ]
            : [],
        },
      },
    });
  }
}
