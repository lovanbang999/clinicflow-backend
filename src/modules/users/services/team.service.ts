import { Injectable } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';

export type AccountState = 'LOCKED' | 'PAUSED' | 'NEW' | 'IN_USE';

/** Everybody who works here on one page. */
@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  async list(now = new Date()) {
    const [staff, waiting] = await Promise.all([
      this.prisma.user.findMany({
        where: { accountType: AccountType.STAFF, deletedAt: null },
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          phone: true,
          avatar: true,
          roles: true,
          licenseNumber: true,
          licenseIssuedAt: true,
          prescriberCode: true,
          isActive: true,
          lockReason: true,
          isPasswordTemp: true,
          lockedUntil: true,
          workingHours: { where: { isActive: true }, select: { id: true } },
          doctorProfile: {
            select: {
              specialties: true,
              qualifications: true,
              yearsOfExperience: true,
              bio: true,
              consultationFee: true,
              room: { select: { id: true, name: true } },
              services: { select: { serviceId: true } },
            },
          },
        },
        orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
      }),
      this.prisma.visit.groupBy({
        by: ['currentDoctorId'],
        where: { visitDate: getClinicTodayUtc(now), status: 'OPEN' },
        _count: true,
      }),
    ]);
    return staff.map(
      ({
        doctorProfile,
        workingHours,
        lockedUntil,
        isPasswordTemp,
        ...person
      }) => ({
        ...person,
        state: stateOf({ ...person, lockedUntil, isPasswordTemp }, now),
        patientsWaiting:
          waiting.find((w) => w.currentDoctorId === person.id)?._count ?? 0,
        doctor:
          doctorProfile && person.roles.includes('DOCTOR')
            ? {
                specialties: doctorProfile.specialties,
                qualifications: doctorProfile.qualifications,
                yearsOfExperience: doctorProfile.yearsOfExperience,
                bio: doctorProfile.bio,
                room: doctorProfile.room,
                fee: doctorProfile.consultationFee
                  ? Number(doctorProfile.consultationFee)
                  : null,
                serviceIds: doctorProfile.services.map((s) => s.serviceId),
                hasHours: workingHours.length > 0,
              }
            : null,
      }),
    );
  }
}

/** PAUSED: too many wrong passwords. NEW: the temporary password is still in use. */
export function stateOf(
  account: {
    isActive: boolean;
    lockedUntil: Date | null;
    isPasswordTemp: boolean;
  },
  now: Date,
): AccountState {
  if (!account.isActive) return 'LOCKED';
  if (account.lockedUntil && account.lockedUntil > now) return 'PAUSED';
  return account.isPasswordTemp ? 'NEW' : 'IN_USE';
}
