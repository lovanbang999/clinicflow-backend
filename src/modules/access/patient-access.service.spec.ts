import { fakeAccess } from 'src/modules/access/testing/fake-access';
import { patientUser, staffUser } from 'src/common/testing/auth-user';

const VIEW = { action: 'RECORD_VIEW', entityType: 'Booking' } as const;

describe('PatientAccessService', () => {
  let access: ReturnType<typeof fakeAccess>;
  beforeEach(() => {
    access = fakeAccess();
  });
  const on = (user: Parameters<typeof access.patientAccess.permissionsOn>[0]) =>
    access.patientAccess.permissionsOn(user, 'profile-1');

  it('gives a doctor nothing on a patient who is not theirs', async () => {
    const doctor = staffUser('DOCTOR');
    expect(await on(doctor)).toEqual([]);
    access.repository.isInCareOf.mockResolvedValue(true);
    expect(await on(doctor)).toEqual(doctor.permissions);
  });

  it('gives a doctor with an open emergency access their usual permissions', async () => {
    access.repository.hasActiveEmergencyAccess.mockResolvedValue(true);
    expect(await on(staffUser('DOCTOR'))).toContain('emr.read');
  });

  it('leaves a doctor who is also clinical lead every record', async () => {
    expect(await on(staffUser(['DOCTOR', 'CLINICAL_LEAD']))).toContain(
      'emr.read',
    );
  });

  it('gives patients permissions on themselves only', async () => {
    access.repository.findPatientProfileId.mockResolvedValue('profile-2');
    expect(await on(patientUser())).toEqual([]);
    access.repository.findPatientProfileId.mockResolvedValue('profile-1');
    expect(await on(patientUser())).toContain('care.self');
  });

  it('logs both the access and the refusal, and hides fields', async () => {
    const record = { diagnosisName: 'Flu', allergies: 'Latex' };
    await expect(
      access.patientAccess.read(
        staffUser('NURSE'),
        'profile-1',
        ['allergy.read'],
        VIEW,
        record,
      ),
    ).resolves.toEqual({ allergies: 'Latex' });
    await expect(
      access.patientAccess.read(
        staffUser('OWNER'),
        'profile-1',
        ['emr.read'],
        VIEW,
        record,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(access.logged()).toEqual(['RECORD_VIEW', 'RECORD_DENIED']);
  });

  it('lets only the doctor of the visit change it, even with emergency access', async () => {
    access.repository.hasActiveEmergencyAccess.mockResolvedValue(true);
    const visit = { doctorId: 'doctor-1', patientProfileId: 'profile-1' };
    const edit = (id: string) =>
      access.patientAccess.edit(staffUser('DOCTOR', { id }), visit, {
        entityType: 'MedicalRecord',
      });
    await expect(edit('doctor-2')).rejects.toMatchObject({ status: 403 });
    await expect(edit('doctor-1')).resolves.toBeUndefined();
    expect(access.logged()).toEqual(['RECORD_DENIED', 'RECORD_EDIT']);
  });

  it('refuses the record when the log cannot be written', async () => {
    access.repository.addAuditLog.mockRejectedValue(new Error('disk full'));
    await expect(
      access.patientAccess.read(
        staffUser('CLINICAL_LEAD'),
        'profile-1',
        ['emr.read'],
        VIEW,
        {},
      ),
    ).rejects.toThrow('disk full');
  });
});
