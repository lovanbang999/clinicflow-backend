import { Inject, Injectable, Logger } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
  TechnicianSpecializationDetail,
} from 'src/core/database/interfaces/user.repository.interface';

@Injectable()
export class TechniciansService {
  private readonly logger = new Logger(TechniciansService.name);

  constructor(
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
  ) {}

  /**
   * Get all active technicians with their specializations
   * Optional filter: categoryId — returns only technicians who have that specialization
   */
  async getTechnicians(categoryId?: string) {
    return this.staffRepository.findTechnicians(categoryId);
  }

  /**
   * Add a specialization category to a technician (admin only)
   */
  async addTechnicianSpecialization(
    technicianId: string,
    categoryId: string,
  ): Promise<TechnicianSpecializationDetail> {
    // Verify user exists and is a TECHNICIAN
    const user = await this.userRepository.findById(technicianId);
    if (!user?.roles.includes(StaffRole.TECHNICIAN)) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Technician not found',
        404,
        'TechnicianSpecialization.add',
      );
    }

    // Upsert — ignore duplicate (unique constraint)
    const spec = await this.staffRepository.addTechnicianSpecialization(
      technicianId,
      categoryId,
    );

    this.logger.log(
      `Added specialization categoryId=${categoryId} to technician ${technicianId}`,
    );

    return spec;
  }

  /**
   * Remove a specialization from a technician (admin only)
   */
  async removeTechnicianSpecialization(
    technicianId: string,
    categoryId: string,
  ) {
    await this.staffRepository.removeTechnicianSpecialization(
      technicianId,
      categoryId,
    );

    this.logger.log(
      `Removed specialization categoryId=${categoryId} from technician ${technicianId}`,
    );

    return null;
  }
}
