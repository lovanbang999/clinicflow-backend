import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { LabFilesService } from './lab-files.service';

describe('LabFilesService', () => {
  const name = `${'a'.repeat(32)}.pdf`;
  const storage = {
    isValidName: jest.fn(),
    read: jest.fn(),
    contentType: jest.fn(),
  };
  const labOrders = { findLabFileOwner: jest.fn() };
  const profiles = { findPatientProfileByUserId: jest.fn() };
  const bookings = { hasTreatmentRelationship: jest.fn() };
  let service: LabFilesService;

  beforeEach(() => {
    jest.resetAllMocks();
    storage.isValidName.mockReturnValue(true);
    storage.read.mockResolvedValue(Buffer.from('pdf'));
    storage.contentType.mockReturnValue('application/pdf');
    labOrders.findLabFileOwner.mockResolvedValue({
      patientProfileId: 'profile-1',
      doctorId: 'doctor-1',
    });
    profiles.findPatientProfileByUserId.mockResolvedValue({ id: 'profile-1' });
    bookings.hasTreatmentRelationship.mockResolvedValue(null);
    service = new LabFilesService(
      storage as never,
      labOrders as never,
      profiles as never,
      bookings as never,
    );
  });

  const open = (role: string, id = 'user-1') =>
    service.getFile(name, { id, role });

  it.each(['ADMIN', 'TECHNICIAN', 'RECEPTIONIST', 'PATIENT'])(
    'lets %s open the file of a result they may view',
    async (role) => {
      await expect(open(role)).resolves.toEqual({
        content: Buffer.from('pdf'),
        contentType: 'application/pdf',
      });
    },
  );

  it('refuses a patient who does not own the result', async () => {
    profiles.findPatientProfileByUserId.mockResolvedValue({ id: 'profile-2' });
    await expect(open('PATIENT')).rejects.toThrow(ForbiddenException);
    expect(storage.read).not.toHaveBeenCalled();
  });

  it('refuses a user without a patient profile', async () => {
    profiles.findPatientProfileByUserId.mockResolvedValue(null);
    await expect(open('PATIENT')).rejects.toThrow(ForbiddenException);
  });

  it('lets the ordering doctor and a treating doctor in, not others', async () => {
    await expect(open('DOCTOR', 'doctor-1')).resolves.toBeDefined();
    await expect(open('DOCTOR', 'doctor-2')).rejects.toThrow(
      ForbiddenException,
    );
    bookings.hasTreatmentRelationship.mockResolvedValue({ id: 'booking-1' });
    await expect(open('DOCTOR', 'doctor-2')).resolves.toBeDefined();
  });

  it('shows an unattached file only to those who record results', async () => {
    labOrders.findLabFileOwner.mockResolvedValue(null);
    await expect(open('TECHNICIAN')).resolves.toBeDefined();
    for (const role of ['PATIENT', 'DOCTOR', 'RECEPTIONIST']) {
      await expect(open(role)).rejects.toThrow(ForbiddenException);
    }
  });

  it('answers 404 for a bad name or a missing file', async () => {
    storage.read.mockResolvedValue(null);
    await expect(open('ADMIN')).rejects.toThrow(NotFoundException);
    storage.isValidName.mockReturnValue(false);
    await expect(open('PATIENT')).rejects.toThrow(NotFoundException);
  });
});
