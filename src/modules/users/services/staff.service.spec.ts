import * as bcrypt from 'bcrypt';
import { StaffRole } from '@prisma/client';
import { fakeAccess } from 'src/modules/access/testing/fake-access';
import { staffUser } from 'src/common/testing/auth-user';
import { StaffService } from './staff.service';

describe('StaffService', () => {
  const users = {
    findById: jest.fn(),
    findByEmail: jest.fn(),
    findByPhone: jest.fn(),
    isUsernameTaken: jest.fn(),
    createStaff: jest.fn(),
    update: jest.fn(),
    setStaffRoles: jest.fn(),
    deactivateStaff: jest.fn(),
  };
  const prisma = { user: { findFirst: jest.fn() } };
  const tokens = { revokeAllForUser: jest.fn() };
  const usersService = { clearPublicDoctorsCache: jest.fn() };
  const owner = staffUser('OWNER');
  let access: ReturnType<typeof fakeAccess>;
  let service: StaffService;

  const nurse = {
    id: 'u-1',
    email: 'ngan@clinic.com',
    username: 'ngan.vt',
    accountType: 'STAFF',
    roles: [StaffRole.NURSE],
    licenseNumber: '000020/HNO-GPHN',
    licenseIssuedAt: new Date('2020-01-01'),
    isActive: true,
    deletedAt: null,
  };
  const newStaff = {
    email: 'tram@clinic.com',
    username: 'tram.hn',
    fullName: 'Tram',
    roles: [StaffRole.RECEPTIONIST, StaffRole.CASHIER],
  };

  beforeEach(() => {
    jest.resetAllMocks();
    users.findById.mockResolvedValue(nurse);
    users.findByEmail.mockResolvedValue(null);
    users.isUsernameTaken.mockResolvedValue(false);
    users.createStaff.mockResolvedValue({ id: 'u-2' });
    users.update.mockResolvedValue(nurse);
    users.setStaffRoles.mockResolvedValue(nurse);
    users.deactivateStaff.mockResolvedValue(nurse);
    access = fakeAccess();
    service = new StaffService(
      users as never,
      tokens as never,
      usersService as never,
      access.patientAccess['auditService'],
      prisma as never,
    );
  });

  it('gives a new account a temporary password and stores only its hash', async () => {
    const { temporaryPassword } = await service.create(owner, newStaff);
    const [data, roles, grantedBy] = users.createStaff.mock.calls[0] as [
      { password: string; isPasswordTemp: boolean },
      StaffRole[],
      string,
    ];
    expect(data.isPasswordTemp).toBe(true);
    expect(await bcrypt.compare(temporaryPassword, data.password)).toBe(true);
    expect(roles).toEqual(newStaff.roles);
    expect(grantedBy).toBe(owner.id);
    expect(access.logged()).toEqual(['STAFF_CREATE']);
  });

  it.each(['NURSE', 'DOCTOR', 'TECHNICIAN', 'CLINICAL_LEAD'] as const)(
    'asks for the practising certificate of a %s',
    async (role) => {
      const dto = { ...newStaff, roles: [role] };
      await expect(service.create(owner, dto)).rejects.toMatchObject({
        status: 400,
      });
      await expect(
        service.create(owner, { ...dto, licenseNumber: '1/HNO-GPHN' }),
      ).rejects.toMatchObject({ status: 400 });
      await service.create(owner, {
        ...dto,
        licenseNumber: '1/HNO-GPHN',
        licenseIssuedAt: '2020-01-01',
      });
      expect(users.createStaff).toHaveBeenCalledTimes(1);
    },
  );

  it('refuses a username or email somebody else has', async () => {
    users.isUsernameTaken.mockResolvedValue(true);
    await expect(service.create(owner, newStaff)).rejects.toMatchObject({
      status: 409,
    });
    users.isUsernameTaken.mockResolvedValue(false);
    users.findByEmail.mockResolvedValue({ id: 'other' });
    await expect(service.create(owner, newStaff)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('does not find patients', async () => {
    users.findById.mockResolvedValue({ ...nurse, accountType: 'PATIENT' });
    await expect(service.findOne('u-1')).rejects.toMatchObject({ status: 404 });
    await expect(service.resetPassword(owner, 'u-1')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('logs a change of roles, and only that', async () => {
    await service.update(owner, 'u-1', { fullName: 'Ngan' });
    expect(access.logged()).toEqual([]);
    await service.update(owner, 'u-1', { roles: ['NURSE', 'RECEPTIONIST'] });
    expect(users.setStaffRoles).toHaveBeenCalledWith(
      'u-1',
      ['NURSE', 'RECEPTIONIST'],
      owner.id,
      expect.anything(),
    );
    expect(access.logged()).toEqual(['STAFF_ROLES']);
  });

  it('keeps at least one owner', async () => {
    users.setStaffRoles.mockResolvedValue('LAST_OWNER');
    await expect(
      service.update(owner, 'u-1', { roles: ['RECEPTIONIST'] }),
    ).rejects.toMatchObject({ status: 409 });
    users.deactivateStaff.mockResolvedValue('LAST_OWNER');
    await expect(service.setActive(owner, 'u-1', false)).rejects.toMatchObject({
      status: 409,
    });
    await expect(service.remove('u-1')).rejects.toMatchObject({ status: 409 });
  });

  it('ends every session of a locked account and after a password reset', async () => {
    await service.setActive(owner, 'u-1', false, 'Left');
    expect(tokens.revokeAllForUser).toHaveBeenCalledTimes(1);
    const { temporaryPassword } = await service.resetPassword(owner, 'u-1');
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(10);
    expect(users.update).toHaveBeenLastCalledWith(
      'u-1',
      expect.objectContaining({
        isPasswordTemp: true,
        failedLoginCount: 0,
        lockedUntil: null,
      }),
    );
    expect(tokens.revokeAllForUser).toHaveBeenCalledTimes(2);
    expect(access.logged()).toEqual(['STAFF_LOCK', 'STAFF_PASSWORD_RESET']);
  });

  it('has one clinical lead, and names who it is', async () => {
    prisma.user.findFirst.mockResolvedValue({ fullName: 'Binh' });
    const refused = {
      response: { messageCode: 'USER.ONE_LEAD', params: { name: 'Binh' } },
    };
    const lead = { roles: [StaffRole.CLINICAL_LEAD] };
    await expect(
      service.create(owner, {
        ...newStaff,
        ...lead,
        licenseNumber: '1',
        licenseIssuedAt: '2020-01-01',
      }),
    ).rejects.toMatchObject(refused);
    await expect(service.update(owner, 'u-1', lead)).rejects.toMatchObject(
      refused,
    );
    users.findById.mockResolvedValue({ ...nurse, ...lead, isActive: false });
    await expect(service.setActive(owner, 'u-1', true)).rejects.toMatchObject(
      refused,
    );
    expect(users.createStaff).not.toHaveBeenCalled();
    expect(users.setStaffRoles).not.toHaveBeenCalled();
  });

  it('does not give two colleagues one phone number', async () => {
    users.findByPhone.mockResolvedValue({ id: 'u-9', accountType: 'STAFF' });
    await expect(
      service.create(owner, { ...newStaff, phone: '0912345678' }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
