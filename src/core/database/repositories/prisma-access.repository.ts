import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, ServiceOrderStatus } from '@prisma/client';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { matchesSearch } from 'src/common/utils/search-text.util';
import { canOpenRelative } from 'src/core/patients/family-rules';
import {
  AuditLogEntry,
  AuditLogFilter,
  EmergencyAccessDetail,
  EmergencyAccessInclude,
  IAccessRepository,
} from '../interfaces/access.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrismaAccessRepository implements IAccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  async isInCareOf(
    doctorId: string,
    patientProfileId: string,
  ): Promise<boolean> {
    const booking = await this.prisma.booking.findFirst({
      where: {
        doctorId,
        patientProfileId,
        status: { notIn: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW] },
      },
      select: { id: true },
    });
    if (booking) return true;

    const visit = await this.prisma.visitDoctor.findFirst({
      where: {
        doctorId,
        status: { not: 'CANCELLED' },
        visit: { patientProfileId },
      },
      select: { id: true },
    });
    if (visit) return true;

    const order = await this.prisma.visitServiceOrder.findFirst({
      where: {
        performedBy: doctorId,
        patientProfileId,
        status: {
          in: [
            ServiceOrderStatus.PAID,
            ServiceOrderStatus.IN_PROGRESS,
            ServiceOrderStatus.COMPLETED,
          ],
        },
      },
      select: { id: true },
    });
    return order !== null;
  }

  async mayOpenAsPatient(
    userId: string,
    patientProfileId: string,
  ): Promise<boolean> {
    const profile = await this.prisma.patientProfile.findUnique({
      where: { id: patientProfileId },
      select: {
        userId: true,
        dateOfBirth: true,
        familyLinks: { where: { userId } },
      },
    });
    if (!profile) return false;
    if (profile.userId === userId) return true;
    const today = getClinicTodayUtc();
    return profile.familyLinks.some((link) =>
      canOpenRelative(link, profile.dateOfBirth, today),
    );
  }

  async addAuditLog(data: Prisma.AuditLogUncheckedCreateInput): Promise<void> {
    await this.prisma.auditLog.create({ data, select: { id: true } });
  }

  async findAuditLogs(
    filter: AuditLogFilter,
  ): Promise<[AuditLogEntry[], number]> {
    const { actorId, patientProfileId, action, search, from, to } = filter;
    const where: Prisma.AuditLogWhereInput = {
      actorId,
      patientProfileId,
      action,
      createdAt: { gte: from, lte: to },
    };
    if (search) {
      const patients = await this.prisma.patientProfile.findMany({
        where: matchesSearch(search),
        select: { id: true },
        take: 200,
      });
      where.OR = [
        { actor: matchesSearch(search) },
        { patientProfileId: { in: patients.map((p) => p.id) } },
      ];
    }

    const [entries, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          actor: { select: { id: true, fullName: true, username: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filter.skip,
        take: filter.take,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const ids = [
      ...new Set(entries.flatMap((entry) => entry.patientProfileId ?? [])),
    ];
    const patients = await this.prisma.patientProfile.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true, patientCode: true },
    });
    const byId = new Map(
      patients.map(({ id, ...patient }) => [id, patient] as const),
    );
    return [
      entries.map((entry) => ({
        ...entry,
        patient: byId.get(entry.patientProfileId ?? '') ?? null,
      })),
      total,
    ];
  }

  async hasActiveEmergencyAccess(
    userId: string,
    patientProfileId: string,
  ): Promise<boolean> {
    const access = await this.prisma.emergencyAccess.findFirst({
      where: { userId, patientProfileId, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    return access !== null;
  }

  async createEmergencyAccess(
    data: Prisma.EmergencyAccessUncheckedCreateInput,
  ): Promise<EmergencyAccessDetail> {
    return this.prisma.emergencyAccess.create({
      data,
      include: EmergencyAccessInclude,
    });
  }

  async findActiveEmergencyAccesses(
    userId: string,
  ): Promise<EmergencyAccessDetail[]> {
    return this.prisma.emergencyAccess.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      include: EmergencyAccessInclude,
      orderBy: { expiresAt: 'desc' },
    });
  }

  async findEmergencyAccesses(
    reviewed: boolean | undefined,
    skip: number,
    take: number,
  ): Promise<[EmergencyAccessDetail[], number]> {
    const where: Prisma.EmergencyAccessWhereInput =
      reviewed === undefined
        ? {}
        : { reviewedAt: reviewed ? { not: null } : null };
    return Promise.all([
      this.prisma.emergencyAccess.findMany({
        where,
        include: EmergencyAccessInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.emergencyAccess.count({ where }),
    ]);
  }

  async findEmergencyAccess(id: string) {
    return this.prisma.emergencyAccess.findUnique({ where: { id } });
  }

  async reviewEmergencyAccess(
    id: string,
    reviewerId: string,
    note?: string,
  ): Promise<boolean> {
    const { count } = await this.prisma.emergencyAccess.updateMany({
      where: { id, reviewedAt: null },
      data: {
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
        reviewNote: note,
      },
    });
    return count === 1;
  }

  async findPatientByCodeOrPhone(codeOrPhone: string) {
    return this.prisma.patientProfile.findFirst({
      where: { OR: [{ patientCode: codeOrPhone }, { phone: codeOrPhone }] },
      select: {
        id: true,
        userId: true,
        fullName: true,
        patientCode: true,
        dateOfBirth: true,
        gender: true,
      },
    });
  }

  async findPatientUserId(patientProfileId: string) {
    return this.prisma.patientProfile.findUnique({
      where: { id: patientProfileId },
      select: { userId: true },
    });
  }
}
