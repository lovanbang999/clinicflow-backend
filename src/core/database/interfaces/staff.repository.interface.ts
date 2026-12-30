import {
  DoctorBreakTime,
  DoctorOffDay,
  DoctorWorkingHours,
  Prisma,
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
  findDoctorWithProfile(id: string): Promise<Prisma.UserGetPayload<{
    include: { doctorProfile: true };
  }> | null>;
}
