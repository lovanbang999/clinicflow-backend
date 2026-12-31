import { Injectable } from '@nestjs/common';
import { LICENSED_ROLES } from 'src/common/permissions/permissions';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { AssistantService } from 'src/modules/ai/assistant.service';
import { MyAppointmentsService } from 'src/modules/patient-area/my-appointments.service';
import { SlotsService } from 'src/modules/schedules/services/slots.service';

/**
 * What a clinic has to make public under article 60 of the Law on Medical
 * Examination and Treatment: its hours, and who practises here at what time.
 */
@Injectable()
export class PublicSiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AdminSettingsService,
    private readonly assistant: AssistantService,
    private readonly appointments: MyAppointmentsService,
    private readonly slots: SlotsService,
  ) {}

  async clinic() {
    const [clinic, hasAssistant, lead] = await Promise.all([
      this.settings.getPublicClinic(),
      this.assistant.isOn(),
      this.prisma.user.findFirst({
        where: {
          roles: { has: 'CLINICAL_LEAD' },
          isActive: true,
          deletedAt: null,
        },
        select: { fullName: true, licenseNumber: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return { ...clinic, hasAssistant, medicalLead: lead };
  }

  async practitioners() {
    const people = await this.prisma.user.findMany({
      where: {
        roles: { hasSome: [...LICENSED_ROLES] },
        licenseNumber: { not: null },
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        fullName: true,
        roles: true,
        licenseNumber: true,
        doctorProfile: { select: { specialties: true } },
        workingHours: {
          where: { isActive: true },
          select: { dayOfWeek: true, startTime: true, endTime: true },
          orderBy: { dayOfWeek: 'asc' },
        },
      },
      orderBy: { fullName: 'asc' },
    });
    return people.map(({ roles, doctorProfile, ...person }) => ({
      ...person,
      // Other roles, such as owner, are nobody's business
      roles: roles.filter((role) => LICENSED_ROLES.includes(role)),
      specialties: doctorProfile?.specialties ?? [],
    }));
  }

  /** The doctors with their first free time, and the services to ask for online. */
  async bookingOptions() {
    const { doctors, services } = await this.appointments.options();
    return {
      doctors: await Promise.all(
        doctors.map(async ({ id, fullName, avatar, fee, days, ...doctor }) => ({
          id,
          fullName,
          avatar,
          specialties: doctor.doctorProfile?.specialties ?? [],
          fee,
          days,
          nextFree: await this.firstFree(id, days),
        })),
      ),
      serviceIds: services.map(({ id }) => id),
    };
  }

  private async firstFree(
    doctorId: string,
    days: { date: string; isOpen: boolean }[],
  ) {
    for (const { date, isOpen } of days) {
      if (!isOpen) continue;
      const { availableSlots } = await this.slots.getAvailableSlots({
        doctorId,
        date,
      });
      const slots: { time: string; available: boolean }[] = availableSlots;
      const free = slots.find(({ available }) => available);
      if (free) return { date, startTime: free.time };
    }
    return null;
  }
}
