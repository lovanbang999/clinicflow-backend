import { coded } from 'src/common/exceptions/coded';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccountType, StaffRole } from '@prisma/client';
import {
  I_LAB_ORDER_REPOSITORY,
  ILabOrderRepository,
} from 'src/core/database/interfaces/lab-order.repository.interface';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { LabFileStorage } from 'src/core/storage/lab-file.storage';

@Injectable()
export class LabFilesService {
  constructor(
    private readonly storage: LabFileStorage,
    @Inject(I_LAB_ORDER_REPOSITORY)
    private readonly labOrderRepository: ILabOrderRepository,
    private readonly patientAccess: PatientAccessService,
  ) {}

  async getFile(
    name: string,
    user: AuthUser,
  ): Promise<{ content: Buffer; contentType: string }> {
    if (!this.storage.isValidName(name)) {
      throw new NotFoundException(coded('UPLOAD.NOT_FOUND', 'File not found'));
    }
    const owner = await this.labOrderRepository.findLabFileOwner(name);
    if (owner) {
      await this.patientAccess.open(
        user,
        owner.patientProfileId,
        ['result.read', 'care.self'],
        { action: 'RECORD_VIEW', entityType: 'LabFile', entityId: name },
      );
      if (user.accountType === AccountType.PATIENT && !owner.isForPatient) {
        throw new NotFoundException(
          coded('UPLOAD.NOT_FOUND', 'File not found'),
        );
      }
    } else if (!user.roles.includes(StaffRole.TECHNICIAN)) {
      // Only who records results previews a file that is not attached yet
      throw new ForbiddenException(
        coded('UPLOAD.VIEW_DENIED', 'You are not allowed to view this file'),
      );
    }

    const content = await this.storage.read(name);
    if (!content)
      throw new NotFoundException(coded('UPLOAD.NOT_FOUND', 'File not found'));
    return { content, contentType: this.storage.contentType(name) };
  }
}
