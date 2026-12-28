import { Inject, Injectable } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import type { AuthUser } from 'src/common/types/express';
import { StaffService } from 'src/modules/users/services/staff.service';
import { AdminSuspendUserDto } from '../users/dto/admin-suspend-user.dto';
import { AdminCreateDoctorDto } from './dto/admin-create-doctor.dto';
import { AdminUpdateDoctorProfileDto } from './dto/admin-update-doctor-profile.dto';
import { FilterDoctorDto } from './dto/filter-doctor.dto';
import { buildPagination } from 'src/common/utils/pagination.util';

@Injectable()
export class AdminDoctorsService {
  constructor(
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
    private readonly staffService: StaffService,
  ) {}

  async getDoctorStatistics() {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const stats =
      await this.staffRepository.getDoctorDashboardStats(startOfMonth);

    return {
      totalDoctors: stats.totalDoctors,
      activeDoctors: stats.activeDoctors,
      inactiveDoctors: stats.totalDoctors - stats.activeDoctors,
      onLeaveDoctors: 0,
      newThisMonth: stats.newThisMonth,
      bySpecialty: stats.bySpecialty,
    };
  }

  /**
   * GET /admin/doctors
   * Paginated list with optional specialty / isActive / search filters.
   */
  async findAllDoctors(filterDto: FilterDoctorDto) {
    const { specialty, isActive, search, page = 1, limit = 10 } = filterDto;

    const [doctors, total] = await this.staffRepository.findAdminDoctorsPage(
      { specialty, isActive, search },
      page,
      limit,
    );

    return {
      doctors,
      pagination: buildPagination(total, page, limit),
    };
  }

  /**
   * GET /admin/doctors/:id
   * Full detail of a single doctor including bookings stats.
   */
  async findOneDoctor(id: string) {
    const doctor = await this.staffRepository.findAdminDoctorDetailById(id);

    if (!doctor) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Doctor retrieval failed',
      );
    }

    return doctor;
  }

  /**
   * PATCH /admin/doctors/:id/profile
   * Update fields on the DoctorProfile table only.
   * If no profile exists yet, it is created (upsert).
   */
  async updateDoctorProfile(id: string, dto: AdminUpdateDoctorProfileDto) {
    // Verify the user exists and is a DOCTOR
    const user = await this.staffRepository.findDoctorById(id);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Profile update failed',
      );
    }

    const profile = await this.staffRepository.upsertDoctorProfileByUserId(
      id,
      dto,
    );

    // If serviceIds is provided, sync DoctorService relations
    if (dto.serviceIds !== undefined) {
      await this.staffRepository.syncDoctorServices(profile.id, dto.serviceIds);
    }

    return profile;
  }

  /**
   * PATCH /admin/doctors/:id/status
   * Suspend (isActive=false) or reinstate (isActive=true) a doctor account.
   */
  async toggleDoctorActive(id: string, dto: AdminSuspendUserDto) {
    const doctor = await this.staffRepository.findDoctorById(id);

    if (!doctor) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Status update failed',
      );
    }

    return this.staffService.setActive(id, dto.isActive, dto.reason);
  }

  /**
   * Create a new doctor user
   */
  createDoctor(actor: AuthUser, dto: AdminCreateDoctorDto) {
    return this.staffService.create(actor, {
      ...dto,
      roles: [StaffRole.DOCTOR],
    });
  }
}
