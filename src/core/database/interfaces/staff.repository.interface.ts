import {
  DoctorBreakTime,
  DoctorOffDay,
  DoctorWorkingHours,
  Prisma,
  User,
} from '@prisma/client';
import {
  PublicDoctorByIdResult,
  PublicDoctorResult,
  TechnicianSpecializationDetail,
} from './user.repository.interface';

export const I_STAFF_REPOSITORY = 'IStaffRepository';

export interface IStaffRepository {
  findPublicDoctors(
    serviceId?: string,
    page?: number,
    limit?: number,
  ): Promise<[PublicDoctorResult[], number]>;
  findPublicDoctorById(id: string): Promise<PublicDoctorByIdResult | null>;
  findDoctorWorkingHours(doctorId: string): Promise<DoctorWorkingHours[]>;
  findDoctorBreakTimesInDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<DoctorBreakTime[]>;
  findDoctorOffDaysInDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<DoctorOffDay[]>;
  countActiveDoctors(): Promise<number>;

  // Relation methods
  syncDoctorServices(
    doctorProfileId: string,
    serviceIds: string[],
  ): Promise<void>;
  addTechnicianSpecialization(
    technicianId: string,
    categoryId: string,
  ): Promise<TechnicianSpecializationDetail>;
  removeTechnicianSpecialization(
    technicianId: string,
    categoryId: string,
  ): Promise<void>;
  findTechnicianSpecializations(
    userId: string,
  ): Promise<{ categoryId: string }[]>;
  findTechnicians(categoryId?: string): Promise<any[]>;
  getDoctorDashboardStats(startOfMonth: Date): Promise<{
    totalDoctors: number;
    activeDoctors: number;
    newThisMonth: number;
    bySpecialty: Record<string, number>;
  }>;
  findAdminDoctorsPage(
    filters: {
      specialty?: string;
      isActive?: boolean;
      search?: string;
    },
    page?: number,
    limit?: number,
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
  >;
  findAdminDoctorDetailById(id: string): Promise<Prisma.UserGetPayload<{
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
  findDoctorById(id: string): Promise<User | null>;
  findDoctorWithProfile(id: string): Promise<Prisma.UserGetPayload<{
    include: { doctorProfile: true };
  }> | null>;
  upsertDoctorProfileByUserId(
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
  >;
}
