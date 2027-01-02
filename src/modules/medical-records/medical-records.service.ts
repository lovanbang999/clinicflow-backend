import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_CLINICAL_REPOSITORY,
  IClinicalRepository,
} from 'src/core/database/interfaces/clinical.repository.interface';
import {
  I_MEDICINE_REPOSITORY,
  IMedicineRepository,
} from 'src/core/database/interfaces/medicine.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { getSkip } from 'src/common/utils/pagination.util';

@Injectable()
export class MedicalRecordsService {
  constructor(
    @Inject(I_CLINICAL_REPOSITORY)
    private readonly clinicalRepository: IClinicalRepository,
    @Inject(I_MEDICINE_REPOSITORY)
    private readonly medicineRepository: IMedicineRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    private readonly patientAccess: PatientAccessService,
  ) {}

  // ICD-10 Search
  async searchICD10(query: string) {
    return this.clinicalRepository.searchICD10(query);
  }

  // Medicine Search
  async searchMedicines(query: string) {
    return this.medicineRepository.searchMedicines(query);
  }

  // Patient History
  async getPatientHistory(
    patientProfileId: string,
    page: number,
    limit: number,
    user: AuthUser,
  ) {
    const patientProfile =
      await this.profileRepository.findPatientProfileById(patientProfileId);
    if (!patientProfile) throw new ApiException('PATIENT.NOT_FOUND');
    await this.patientAccess.open(
      user,
      patientProfileId,
      ['emr.read', 'care.self'],
      { action: 'RECORD_VIEW', entityType: 'PatientHistory' },
    );

    const skip = getSkip(page, limit);
    const [visits, total] = await this.clinicalRepository.findPatientHistory(
      patientProfileId,
      skip,
      limit,
    );

    return {
      patientProfile: {
        id: patientProfile.id,
        patientCode: patientProfile.patientCode,
        fullName: patientProfile.fullName,
        dateOfBirth: patientProfile.dateOfBirth,
        gender: patientProfile.gender,
        phone: patientProfile.phone,
        bloodType: patientProfile.bloodType,
        allergies: patientProfile.allergies,
        chronicConditions: patientProfile.chronicConditions,
      },
      items: visits,
      visits: visits,
      total,
      page,
      limit,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
