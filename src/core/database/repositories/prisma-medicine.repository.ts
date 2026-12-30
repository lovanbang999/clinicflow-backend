import { Injectable } from '@nestjs/common';
import { Medicine } from '@prisma/client';
import { IMedicineRepository } from '../interfaces/medicine.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { matchesSearch } from 'src/common/utils/search-text.util';

@Injectable()
export class PrismaMedicineRepository implements IMedicineRepository {
  constructor(private readonly prisma: PrismaService) {}

  async searchMedicines(query: string): Promise<Medicine[]> {
    if (!query) {
      return this.prisma.medicine.findMany({
        where: { isActive: true, kind: 'DRUG' },
        take: 10,
        orderBy: { brandName: 'asc' },
      });
    }
    return this.prisma.medicine.findMany({
      where: {
        isActive: true,
        kind: 'DRUG',
        ...matchesSearch(query),
      },
      take: 20,
      orderBy: { brandName: 'asc' },
    });
  }
}
