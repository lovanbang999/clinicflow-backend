import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { NotificationType, StaffRole } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { buildPagination, getSkip } from 'src/common/utils/pagination.util';
import {
  I_ACCESS_REPOSITORY,
  IAccessRepository,
} from 'src/core/database/interfaces/access.repository.interface';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { AuditService } from './audit.service';
import { EmergencyAccessQueryDto } from './dto/access-queries.dto';
import { OpenEmergencyAccessDto } from './dto/open-emergency-access.dto';
import { PatientAccessService } from './patient-access.service';

export const EMERGENCY_ACCESS_MINUTES = 60;

@Injectable()
export class EmergencyAccessService {
  private readonly logger = new Logger(EmergencyAccessService.name);

  constructor(
    @Inject(I_ACCESS_REPOSITORY)
    private readonly accessRepository: IAccessRepository,
    private readonly patientAccess: PatientAccessService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** Name and code only: enough to be sure it is the right person. */
  async findPatient(user: AuthUser, codeOrPhone: string) {
    const patient =
      await this.accessRepository.findPatientByCodeOrPhone(codeOrPhone);
    if (!patient) {
      throw new ApiException(
        MessageCodes.PATIENT_NOT_FOUND,
        'Patient not found',
        HttpStatus.NOT_FOUND,
      );
    }
    const { id, fullName, patientCode, dateOfBirth, gender } = patient;
    return {
      id,
      fullName,
      patientCode,
      dateOfBirth,
      gender,
      canOpen: await this.patientAccess.isTreating(user.id, id),
    };
  }

  async open(user: AuthUser, dto: OpenEmergencyAccessDto) {
    const { patientProfileId, reason } = dto;
    const patient =
      await this.accessRepository.findPatientUserId(patientProfileId);
    if (!patient) {
      throw new ApiException(
        MessageCodes.PATIENT_NOT_FOUND,
        'Patient not found',
        HttpStatus.NOT_FOUND,
      );
    }
    if (await this.patientAccess.isTreating(user.id, patientProfileId)) {
      throw new ApiException(
        MessageCodes.EMERGENCY_NOT_NEEDED,
        'You can already open this record',
        HttpStatus.CONFLICT,
      );
    }

    // The log first: no access without a trace
    await this.auditService.record(user, {
      action: 'EMERGENCY_OPEN',
      entityType: 'PatientProfile',
      entityId: patientProfileId,
      patientProfileId,
      detail: { reason },
    });
    const access = await this.accessRepository.createEmergencyAccess({
      userId: user.id,
      patientProfileId,
      reason,
      expiresAt: new Date(Date.now() + EMERGENCY_ACCESS_MINUTES * 60_000),
    });

    await this.notify(user, access.id, patient.userId, {
      patientName: access.patientProfile.fullName,
      reason,
    });
    return access;
  }

  /** Both the clinical leads and the patient learn about it. */
  private async notify(
    user: AuthUser,
    emergencyAccessId: string,
    patientUserId: string | null,
    { patientName, reason }: { patientName: string; reason: string },
  ) {
    await this.notificationsService.notifyRole({
      role: StaffRole.CLINICAL_LEAD,
      title: 'Mở khẩn hồ sơ',
      content: `${user.fullName} đã mở khẩn hồ sơ của ${patientName}. Lý do: ${reason}`,
      type: NotificationType.SYSTEM,
      metadata: { emergencyAccessId },
    });
    if (!patientUserId) return;
    try {
      await this.notificationsService.createInAppNotification({
        userId: patientUserId,
        title: 'Hồ sơ của bạn được mở khẩn',
        content: `Bác sĩ ${user.fullName} đã mở hồ sơ bệnh án của bạn. Lý do: ${reason}`,
        type: NotificationType.SYSTEM,
        metadata: { emergencyAccessId },
      });
    } catch (error) {
      this.logger.error('Failed to tell the patient about it', error);
    }
  }

  findActive(user: AuthUser) {
    return this.accessRepository.findActiveEmergencyAccesses(user.id);
  }

  async findAll({ reviewed, page = 1, limit = 10 }: EmergencyAccessQueryDto) {
    const [items, total] = await this.accessRepository.findEmergencyAccesses(
      reviewed,
      getSkip(page, limit),
      limit,
    );
    return { items, pagination: buildPagination(total, page, limit) };
  }

  async review(user: AuthUser, id: string, note?: string) {
    const access = await this.accessRepository.findEmergencyAccess(id);
    if (!access) {
      throw new ApiException(
        MessageCodes.EMERGENCY_NOT_FOUND,
        'Emergency access not found',
        HttpStatus.NOT_FOUND,
      );
    }
    if (access.userId === user.id) {
      throw new ApiException(
        MessageCodes.EMERGENCY_OWN_REVIEW,
        'Somebody else has to review your own access',
        HttpStatus.FORBIDDEN,
      );
    }
    const reviewed = await this.accessRepository.reviewEmergencyAccess(
      id,
      user.id,
      note,
    );
    if (!reviewed) {
      throw new ApiException(
        MessageCodes.EMERGENCY_ALREADY_REVIEWED,
        'This access was already reviewed',
        HttpStatus.CONFLICT,
      );
    }
    await this.auditService.record(user, {
      action: 'EMERGENCY_REVIEW',
      entityType: 'EmergencyAccess',
      entityId: id,
      patientProfileId: access.patientProfileId,
      detail: { note: note ?? null },
    });
    return null;
  }
}
