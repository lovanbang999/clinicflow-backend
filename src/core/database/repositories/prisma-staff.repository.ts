import { Injectable } from '@nestjs/common';
import {
  DoctorBreakTime,
  DoctorOffDay,
  DoctorWorkingHours,
  Prisma,
  User,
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
import { matchesSearch } from 'src/common/utils/search-text.util';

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
          email: true,
          fullName: true,
          phone: true,
          avatar: true,
          dateOfBirth: true,
          gender: true,
          address: true,
          roles: true,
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
          offDays: {
            where: {
              offDate: {
                gte: new Date(new Date().setUTCHours(0, 0, 0, 0)),
                lte: new Date(new Date().setUTCHours(23, 59, 59, 999)),
              },
            },
            select: {
              offDate: true,
              reason: true,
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
        email: true,
        fullName: true,
        phone: true,
        avatar: true,
        gender: true,
        roles: true,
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
        offDays: {
          where: {
            offDate: {
              gte: new Date(new Date().setUTCHours(0, 0, 0, 0)),
              lte: new Date(new Date().setUTCHours(23, 59, 59, 999)),
            },
          },
          select: {
            offDate: true,
            reason: true,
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

  async countActiveDoctors(): Promise<number> {
    return this.prisma.user.count({
      where: {
        roles: { has: StaffRole.DOCTOR },
        isActive: true,
        deletedAt: null,
      },
    });
  }

  async syncDoctorServices(
    doctorProfileId: string,
    serviceIds: string[],
  ): Promise<void> {
    await this.prisma.doctorService.deleteMany({
      where: { doctorProfileId },
    });
    if (serviceIds.length > 0) {
      await this.prisma.doctorService.createMany({
        data: serviceIds.map((serviceId) => ({
          doctorProfileId,
          serviceId,
        })),
      });
    }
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

  async getDoctorDashboardStats(startOfMonth: Date): Promise<{
    totalDoctors: number;
    activeDoctors: number;
    newThisMonth: number;
    bySpecialty: Record<string, number>;
  }> {
    const [totalDoctors, activeDoctors, newThisMonth, profilesWithSpecialties] =
      await Promise.all([
        this.prisma.user.count({ where: { roles: { has: StaffRole.DOCTOR } } }),
        this.prisma.user.count({
          where: { roles: { has: StaffRole.DOCTOR }, isActive: true },
        }),
        this.prisma.user.count({
          where: {
            roles: { has: StaffRole.DOCTOR },
            createdAt: { gte: startOfMonth },
          },
        }),
        this.prisma.doctorProfile.findMany({
          select: { specialties: true },
          where: { user: { isActive: true } },
        }),
      ]);

    const bySpecialty: Record<string, number> = {};
    for (const p of profilesWithSpecialties) {
      if (Array.isArray(p.specialties)) {
        for (const sp of p.specialties as string[]) {
          bySpecialty[sp] = (bySpecialty[sp] ?? 0) + 1;
        }
      }
    }

    return {
      totalDoctors,
      activeDoctors,
      newThisMonth,
      bySpecialty,
    };
  }

  async findAdminDoctorsPage(
    filters: {
      specialty?: string;
      isActive?: boolean;
      search?: string;
    },
    page = 1,
    limit = 10,
  ): Promise<
    [
      Prisma.UserGetPayload<{
        select: {
          id: true;
          email: true;
          fullName: true;
          phone: true;
          avatar: true;
          isActive: true;
          createdAt: true;
          updatedAt: true;
          doctorProfile: {
            select: {
              id: true;
              specialties: true;
              qualifications: true;
              yearsOfExperience: true;
              bio: true;
              rating: true;
              reviewCount: true;
              consultationFee: true;
              roomId: true;
              room: {
                select: {
                  id: true;
                  name: true;
                };
              };
            };
          };
        };
      }>[],
      number,
    ]
  > {
    const { specialty, isActive, search } = filters;
    const skip = getSkip(page, limit);

    const where: Prisma.UserWhereInput = {
      roles: { has: StaffRole.DOCTOR },
    };

    if (typeof isActive === 'boolean') {
      where.isActive = isActive;
    }

    if (search) {
      Object.assign(where, matchesSearch(search));
    }

    if (specialty) {
      where.doctorProfile = {
        specialties: { string_contains: specialty },
      };
    }

    const [doctors, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          avatar: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          doctorProfile: {
            select: {
              id: true,
              specialties: true,
              qualifications: true,
              yearsOfExperience: true,
              bio: true,
              rating: true,
              reviewCount: true,
              consultationFee: true,
              roomId: true,
              room: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);

    return [doctors, total] as [
      Prisma.UserGetPayload<{
        select: {
          id: true;
          email: true;
          fullName: true;
          phone: true;
          avatar: true;
          isActive: true;
          createdAt: true;
          updatedAt: true;
          doctorProfile: {
            select: {
              id: true;
              specialties: true;
              qualifications: true;
              yearsOfExperience: true;
              bio: true;
              rating: true;
              reviewCount: true;
              consultationFee: true;
              roomId: true;
              room: {
                select: {
                  id: true;
                  name: true;
                };
              };
            };
          };
        };
      }>[],
      number,
    ];
  }

  async findAdminDoctorDetailById(id: string): Promise<Prisma.UserGetPayload<{
    select: {
      id: true;
      email: true;
      fullName: true;
      phone: true;
      avatar: true;
      gender: true;
      address: true;
      isActive: true;
      createdAt: true;
      updatedAt: true;
      doctorProfile: {
        select: {
          id: true;
          specialties: true;
          qualifications: true;
          yearsOfExperience: true;
          bio: true;
          rating: true;
          reviewCount: true;
          consultationFee: true;
          roomId: true;
          room: {
            select: {
              id: true;
              name: true;
            };
          };
          services: {
            select: {
              service: {
                select: {
                  id: true;
                  name: true;
                };
              };
            };
          };
        };
      };
      _count: {
        select: {
          bookingsAsDoctor: {
            where: { status: 'COMPLETED' };
          };
        };
      };
    };
  }> | null> {
    return this.prisma.user.findFirst({
      where: { id, roles: { has: StaffRole.DOCTOR } },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        avatar: true,
        gender: true,
        address: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        doctorProfile: {
          select: {
            id: true,
            specialties: true,
            qualifications: true,
            yearsOfExperience: true,
            bio: true,
            rating: true,
            reviewCount: true,
            consultationFee: true,
            roomId: true,
            room: {
              select: {
                id: true,
                name: true,
              },
            },
            services: {
              select: {
                service: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
              },
            },
          },
        },
        _count: {
          select: {
            bookingsAsDoctor: {
              where: { status: 'COMPLETED' },
            },
          },
        },
      },
    }) as unknown as Promise<Prisma.UserGetPayload<{
      select: {
        id: true;
        email: true;
        fullName: true;
        phone: true;
        avatar: true;
        gender: true;
        address: true;
        isActive: true;
        createdAt: true;
        updatedAt: true;
        doctorProfile: {
          select: {
            id: true;
            specialties: true;
            qualifications: true;
            yearsOfExperience: true;
            bio: true;
            rating: true;
            reviewCount: true;
            consultationFee: true;
            roomId: true;
            room: {
              select: {
                id: true;
                name: true;
              };
            };
            services: {
              select: {
                service: {
                  select: {
                    id: true;
                    name: true;
                  };
                };
              };
            };
          };
        };
        _count: {
          select: {
            bookingsAsDoctor: {
              where: { status: 'COMPLETED' };
            };
          };
        };
      };
    }> | null>;
  }

  async findDoctorById(id: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { id, roles: { has: StaffRole.DOCTOR } },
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

  async upsertDoctorProfileByUserId(
    userId: string,
    data: {
      specialties?: string[];
      qualifications?: string[];
      yearsOfExperience?: number;
      bio?: string | null;
      rating?: number;
      consultationFee?: number;
      roomId?: string | null;
    },
  ): Promise<
    Prisma.DoctorProfileGetPayload<{
      select: {
        id: true;
        userId: true;
        specialties: true;
        qualifications: true;
        yearsOfExperience: true;
        bio: true;
        rating: true;
        reviewCount: true;
        consultationFee: true;
        roomId: true;
        room: {
          select: {
            id: true;
            name: true;
          };
        };
        updatedAt: true;
      };
    }>
  > {
    return this.prisma.doctorProfile.upsert({
      where: { userId },
      create: {
        userId,
        specialties: data.specialties ?? [],
        qualifications: data.qualifications ?? [],
        yearsOfExperience: data.yearsOfExperience ?? 0,
        bio: data.bio ?? null,
        rating: data.rating ?? 0,
        consultationFee: data.consultationFee ?? 0,
        roomId: data.roomId ?? null,
      },
      update: {
        ...(data.specialties !== undefined && {
          specialties: data.specialties,
        }),
        ...(data.qualifications !== undefined && {
          qualifications: data.qualifications,
        }),
        ...(data.yearsOfExperience !== undefined && {
          yearsOfExperience: data.yearsOfExperience,
        }),
        ...(data.bio !== undefined && { bio: data.bio }),
        ...(data.rating !== undefined && { rating: data.rating }),
        ...(data.consultationFee !== undefined && {
          consultationFee: data.consultationFee,
        }),
        ...(data.roomId !== undefined && { roomId: data.roomId }),
      },
      select: {
        id: true,
        userId: true,
        specialties: true,
        qualifications: true,
        yearsOfExperience: true,
        bio: true,
        rating: true,
        reviewCount: true,
        consultationFee: true,
        roomId: true,
        room: {
          select: {
            id: true,
            name: true,
          },
        },
        updatedAt: true,
      },
    }) as unknown as Promise<
      Prisma.DoctorProfileGetPayload<{
        select: {
          id: true;
          userId: true;
          specialties: true;
          qualifications: true;
          yearsOfExperience: true;
          bio: true;
          rating: true;
          reviewCount: true;
          consultationFee: true;
          roomId: true;
          room: {
            select: {
              id: true;
              name: true;
            };
          };
          updatedAt: true;
        };
      }>
    >;
  }
}
