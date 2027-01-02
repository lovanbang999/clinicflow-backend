import { Injectable } from '@nestjs/common';
import { Prisma, StaffRole } from '@prisma/client';
import { IStaffRepository } from '../interfaces/staff.repository.interface';
import { PublicDoctorResult } from '../interfaces/user.repository.interface';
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
}
