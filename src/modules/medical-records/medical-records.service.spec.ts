import { fakeAccess } from 'src/modules/access/testing/fake-access';
import { staffUser } from 'src/common/testing/auth-user';
import { MedicalRecordsService } from './medical-records.service';

describe('MedicalRecordsService', () => {
  const clinical = { findPatientHistory: jest.fn() };
  const profiles = { findPatientProfileById: jest.fn() };
  const doctor = staffUser('DOCTOR');
  let access: ReturnType<typeof fakeAccess>;
  let service: MedicalRecordsService;

  beforeEach(() => {
    jest.clearAllMocks();
    access = fakeAccess();
    service = new MedicalRecordsService(
      clinical as never,
      {} as never,
      profiles as never,
      access.patientAccess,
    );
  });

  it('lists the visits of a patient and notes who looked', async () => {
    profiles.findPatientProfileById.mockResolvedValue({
      id: 'patient-1',
      fullName: 'An',
      allergies: 'Penicillin',
      nationalId: '001',
    });
    access.repository.isInCareOf.mockResolvedValue(true);
    clinical.findPatientHistory.mockResolvedValue([[{ id: 'record-1' }], 11]);

    const history = await service.getPatientHistory('patient-1', 2, 5, doctor);

    expect(clinical.findPatientHistory).toHaveBeenCalledWith('patient-1', 5, 5);
    expect(history.items).toEqual([{ id: 'record-1' }]);
    expect(history.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 11,
      totalPages: 3,
    });
    expect(history.patientProfile).not.toHaveProperty('nationalId');
    expect(access.logged()).toEqual(['RECORD_VIEW']);
  });

  it('does not know a patient who is not there', async () => {
    profiles.findPatientProfileById.mockResolvedValue(null);
    await expect(
      service.getPatientHistory('unknown', 1, 5, doctor),
    ).rejects.toMatchObject({ status: 404 });
    expect(clinical.findPatientHistory).not.toHaveBeenCalled();
  });
});
