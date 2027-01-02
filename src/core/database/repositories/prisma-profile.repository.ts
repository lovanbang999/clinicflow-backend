import { Injectable } from '@nestjs/common';
import { PatientProfile } from '@prisma/client';
import { IProfileRepository } from '../interfaces/profile.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrismaProfileRepository implements IProfileRepository {
  constructor(private readonly prisma: PrismaService) {}
  async patientCodeExists(patientCode: string): Promise<boolean> {
    const count = await this.prisma.patientProfile.count({
      where: { patientCode },
    });
    return count > 0;
  }

  async findHighestPatientCodeNumber(prefix: string): Promise<number> {
    // Compare as numbers: as text, "10000" sorts before "9999"
    const [row] = await this.prisma.$queryRaw<{ highest: number | null }[]>`
      SELECT MAX(CAST(SUBSTRING("patientCode" FROM ${prefix.length + 1}::int) AS INTEGER)) AS highest
      FROM patient_profiles
      WHERE "patientCode" ~ ${`^${prefix}[0-9]{1,9}$`}`;
    return row?.highest ?? 0;
  }

  async findPatientProfileById(id: string): Promise<PatientProfile | null> {
    return this.prisma.patientProfile.findUnique({
      where: { id },
    });
  }
}
