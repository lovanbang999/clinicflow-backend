import { Injectable } from '@nestjs/common';
import type { AuthUser } from 'src/common/types/express';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { DiseasesService } from './diseases.service';
import { SEVERE } from './safety.dto';

/** What must not be forgotten: incidents, notifiable diseases, dangerous results. */
@Injectable()
export class SafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly diseases: DiseasesService,
  ) {}

  // ── The red bars on top of every screen ────────────────────────────────

  async alerts(user: AuthUser) {
    const can = (p: AuthUser['permissions'][number]) =>
      user.permissions.includes(p);
    const [critical, diseases, severeIncidents] = await Promise.all([
      this.critical(user),
      can('disease.report') ? this.diseases.waiting(user) : [],
      can('emergency.review')
        ? this.prisma.incident.findMany({
            where: {
              status: 'OPEN',
              level: { in: SEVERE },
              calledAt: null,
            },
            select: { id: true, number: true, level: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
          })
        : [],
    ]);
    return { critical, diseases, severeIncidents };
  }

  /** The doctor, whoever found it until they called, and later the lead. */
  private async critical(user: AuthUser) {
    const isLead = user.permissions.includes('emr.read.all');
    const alerts = await this.prisma.criticalAlert.findMany({
      where: {
        acknowledgedAt: null,
        OR: [
          { doctorId: user.id },
          { raisedById: user.id, calledAt: null },
          ...(isLead ? [{ escalatedAt: { not: null } }] : []),
        ],
      },
      include: {
        order: {
          select: {
            serviceId: true,
            serviceName: true,
            visit: {
              select: {
                patientProfile: { select: { fullName: true } },
              },
            },
          },
        },
      },
      orderBy: { raisedAt: 'asc' },
    });
    return alerts.map(({ order, ...alert }) => ({
      ...alert,
      serviceId: order.serviceId,
      serviceName: order.serviceName,
      patientName: order.visit?.patientProfile.fullName ?? '',
      isMine: alert.doctorId === user.id,
    }));
  }
}
