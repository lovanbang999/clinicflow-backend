import { Injectable } from '@nestjs/common';
import {
  DoctorBreakTime,
  DoctorOffDay,
  DoctorWorkingHours,
  Prisma,
  StaffRole,
} from '@prisma/client';
import { IStaffRepository } from '../interfaces/staff.repository.interface';
import {
  PublicDoctorByIdResult,
  PublicDoctorResult,
  TechnicianSpecializationDetail,
} from '../interfaces/user.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { getSkip } from 'src/common/utils/pagination.util';

@Injectable()
export class PrismaStaffRepository implements IStaffRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPublicDoctors(
    serviceId?: string,
    page = 1,
    limit = 100,
  ): Promise<[PublicDoctorResult[], number]> {
    const skip = getSkip(page, limit);

    const where: Prisma.UserWhereInput = {
      roles: { has: StaffRole.DOCTOR },
      isActive: true,
      deletedAt: null,
      ...(serviceId
        ? {
            doctorProfile: {
              services: {
                some: { serviceId },
              },
            },
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          fullName: true,
          avatar: true,
          gender: true,
          licenseNumber: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          doctorProfile: {
            select: {
              specialties: true,
              qualifications: true,
              yearsOfExperience: true,
              bio: true,
              consultationFee: true,
              rating: true,
              reviewCount: true,
              services: {
                select: {
                  service: {
                    select: {
                      id: true,
                      name: true,
                      categoryId: true,
                      durationMinutes: true,
                      price: true,
                    },
                  },
                },
              },
            },
          },
          workingHours: {
            select: {
              dayOfWeek: true,
              startTime: true,
              endTime: true,
            },
          },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);
    return [users as PublicDoctorResult[], total];
  }

  async findPublicDoctorById(
    id: string,
  ): Promise<PublicDoctorByIdResult | null> {
    return this.prisma.user.findFirst({
      where: {
        id,
        roles: { has: StaffRole.DOCTOR },
        isActive: true,
      },
      select: {
        id: true,
        fullName: true,
        avatar: true,
        gender: true,
        licenseNumber: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        doctorProfile: {
          select: {
            specialties: true,
            qualifications: true,
            yearsOfExperience: true,
            bio: true,
            consultationFee: true,
            rating: true,
            reviewCount: true,
          },
        },
        workingHours: {
          select: {
            dayOfWeek: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });
  }

  async findDoctorWorkingHours(
    doctorId: string,
  ): Promise<DoctorWorkingHours[]> {
    return this.prisma.doctorWorkingHours.findMany({
      where: { doctorId },
    });
  }

  async findDoctorBreakTimesInDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<DoctorBreakTime[]> {
    return this.prisma.doctorBreakTime.findMany({
      where: {
        doctorId,
        breakDate: {
          gte: startDate,
          lte: endDate,
        },
      },
    });
  }

  async findDoctorOffDaysInDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<DoctorOffDay[]> {
    return this.prisma.doctorOffDay.findMany({
      where: {
        doctorId,
        offDate: {
          gte: startDate,
          lte: endDate,
        },
      },
    });
  }

  async addTechnicianSpecialization(
    technicianId: string,
    categoryId: string,
  ): Promise<TechnicianSpecializationDetail> {
    return this.prisma.technicianSpecialization.upsert({
      where: { userId_categoryId: { userId: technicianId, categoryId } },
      create: { userId: technicianId, categoryId },
      update: {},
      include: { category: { select: { id: true, name: true, code: true } } },
    }) as unknown as Promise<TechnicianSpecializationDetail>;
  }

  async removeTechnicianSpecialization(
    technicianId: string,
    categoryId: string,
  ): Promise<void> {
    await this.prisma.technicianSpecialization.deleteMany({
      where: { userId: technicianId, categoryId },
    });
  }

  async findTechnicianSpecializations(
    userId: string,
  ): Promise<{ categoryId: string }[]> {
    return this.prisma.technicianSpecialization.findMany({
      where: { userId },
      select: { categoryId: true },
    });
  }

  async findTechnicians(categoryId?: string): Promise<any[]> {
    const where: Prisma.UserWhereInput = {
      roles: { has: StaffRole.TECHNICIAN },
      isActive: true,
      deletedAt: null,
      ...(categoryId
        ? {
            technicianSpecializations: {
              some: { categoryId },
            },
          }
        : {}),
    };

    return this.prisma.user.findMany({
      where,
      select: {
        id: true,
        fullName: true,
        avatar: true,
        phone: true,
        technicianSpecializations: {
          select: {
            id: true,
            categoryId: true,
            category: {
              select: { id: true, name: true, code: true },
            },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  async findDoctorWithProfile(id: string): Promise<Prisma.UserGetPayload<{
    include: { doctorProfile: true };
  }> | null> {
    return this.prisma.user.findFirst({
      where: { id, roles: { has: StaffRole.DOCTOR } },
      include: { doctorProfile: true },
    }) as unknown as Promise<Prisma.UserGetPayload<{
      include: { doctorProfile: true };
    }> | null>;
  }
}
