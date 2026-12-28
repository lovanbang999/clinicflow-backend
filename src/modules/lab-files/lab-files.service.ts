import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_LAB_ORDER_REPOSITORY,
  ILabOrderRepository,
} from 'src/core/database/interfaces/lab-order.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import { LabFileStorage } from 'src/core/storage/lab-file.storage';

type LabFileUser = { id: string; role: string };

@Injectable()
export class LabFilesService {
  constructor(
    private readonly storage: LabFileStorage,
    @Inject(I_LAB_ORDER_REPOSITORY)
    private readonly labOrderRepository: ILabOrderRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
  ) {}

  async getFile(
    name: string,
    user: LabFileUser,
  ): Promise<{ content: Buffer; contentType: string }> {
    if (!this.storage.isValidName(name)) {
      throw new NotFoundException('File not found');
    }
    if (!(await this.canView(name, user))) {
      throw new ForbiddenException('You are not allowed to view this file');
    }

    const content = await this.storage.read(name);
    if (!content) throw new NotFoundException('File not found');
    return { content, contentType: this.storage.contentType(name) };
  }

  /** Same rules as viewing the lab order the file belongs to. */
  private async canView(name: string, user: LabFileUser): Promise<boolean> {
    // They record results, so they also preview files not attached yet.
    if (user.role === 'ADMIN' || user.role === 'TECHNICIAN') return true;

    const owner = await this.labOrderRepository.findLabFileOwner(name);
    if (!owner) return false;

    switch (user.role) {
      case 'RECEPTIONIST':
        return true;
      case 'PATIENT': {
        const profile = await this.profileRepository.findPatientProfileByUserId(
          user.id,
        );
        return profile?.id === owner.patientProfileId;
      }
      case 'DOCTOR':
        return (
          owner.doctorId === user.id ||
          !!(await this.bookingRepository.hasTreatmentRelationship(
            user.id,
            owner.patientProfileId,
          ))
        );
      default:
        return false;
    }
  }
}
