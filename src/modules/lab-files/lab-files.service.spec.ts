import { NotFoundException } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { fakeAccess } from 'src/modules/access/testing/fake-access';
import { patientUser, staffUser } from 'src/common/testing/auth-user';
import { LabFilesService } from './lab-files.service';

describe('LabFilesService', () => {
  const name = `${'a'.repeat(32)}.pdf`;
  const storage = {
    isValidName: jest.fn(),
    read: jest.fn(),
    contentType: jest.fn(),
  };
  const labOrders = { findLabFileOwner: jest.fn() };
  let access: ReturnType<typeof fakeAccess>;
  let service: LabFilesService;

  beforeEach(() => {
    jest.resetAllMocks();
    storage.isValidName.mockReturnValue(true);
    storage.read.mockResolvedValue(Buffer.from('pdf'));
    storage.contentType.mockReturnValue('application/pdf');
    labOrders.findLabFileOwner.mockResolvedValue({
      patientProfileId: 'profile-1',
      doctorId: 'doctor-1',
      isForPatient: true,
    });
    access = fakeAccess();
    service = new LabFilesService(
      storage as never,
      labOrders as never,
      access.patientAccess,
    );
  });

  const refused = { status: 403 };

  it.each(['TECHNICIAN', 'CLINICAL_LEAD'] as const)(
    'lets a %s open the file, and logs it',
    async (role) => {
      await expect(service.getFile(name, staffUser(role))).resolves.toEqual({
        content: Buffer.from('pdf'),
        contentType: 'application/pdf',
      });
      expect(access.logged()).toEqual(['RECORD_VIEW']);
    },
  );

  it.each(['RECEPTIONIST', 'CASHIER', 'NURSE', 'PHARMACIST', 'OWNER'] as const)(
    'refuses a %s, and logs the attempt',
    async (role) => {
      await expect(
        service.getFile(name, staffUser(role)),
      ).rejects.toMatchObject(refused);
      expect(storage.read).not.toHaveBeenCalled();
      expect(access.logged()).toEqual(['RECORD_DENIED']);
    },
  );

  it('lets a patient open only their own', async () => {
    await expect(service.getFile(name, patientUser())).rejects.toMatchObject(
      refused,
    );
    access.repository.mayOpenAsPatient.mockResolvedValue(false);
    await expect(service.getFile(name, patientUser())).rejects.toMatchObject(
      refused,
    );
    access.repository.mayOpenAsPatient.mockResolvedValue(true);
    await expect(service.getFile(name, patientUser())).resolves.toBeDefined();
  });

  it('keeps a result from the patient until the doctor has explained it', async () => {
    access.repository.mayOpenAsPatient.mockResolvedValue(true);
    labOrders.findLabFileOwner.mockResolvedValue({
      patientProfileId: 'profile-1',
      doctorId: 'doctor-1',
      isForPatient: false,
    });
    await expect(service.getFile(name, patientUser())).rejects.toMatchObject({
      status: 404,
    });
  });

  it('lets a doctor in who treats the patient or has emergency access', async () => {
    const doctor = staffUser('DOCTOR');
    await expect(service.getFile(name, doctor)).rejects.toMatchObject(refused);
    access.repository.isInCareOf.mockResolvedValue(true);
    await expect(service.getFile(name, doctor)).resolves.toBeDefined();
    access.repository.isInCareOf.mockResolvedValue(false);
    access.repository.hasActiveEmergencyAccess.mockResolvedValue(true);
    await expect(service.getFile(name, doctor)).resolves.toBeDefined();
  });

  it('shows an unattached file only to those who record results', async () => {
    labOrders.findLabFileOwner.mockResolvedValue(null);
    for (const user of [
      patientUser(),
      ...Object.values(StaffRole).map((role) => staffUser(role)),
    ]) {
      const file = service.getFile(name, user);
      if (user.roles.includes('TECHNICIAN')) {
        await expect(file).resolves.toBeDefined();
      } else {
        await expect(file).rejects.toMatchObject(refused);
      }
    }
  });

  it('answers 404 for a bad name or a missing file', async () => {
    const technician = staffUser('TECHNICIAN');
    storage.read.mockResolvedValue(null);
    await expect(service.getFile(name, technician)).rejects.toThrow(
      NotFoundException,
    );
    storage.isValidName.mockReturnValue(false);
    await expect(service.getFile(name, patientUser())).rejects.toThrow(
      NotFoundException,
    );
  });
});
