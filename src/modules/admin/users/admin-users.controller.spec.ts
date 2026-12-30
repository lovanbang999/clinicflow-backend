import { ForbiddenException } from '@nestjs/common';
import { staffUser } from 'src/common/testing/auth-user';
import { CreateStaffDto } from 'src/modules/users/dto/create-staff.dto';
import { StaffService } from 'src/modules/users/services/staff.service';
import { TeamService } from 'src/modules/users/services/team.service';
import { AdminUsersController } from './admin-users.controller';

describe('AdminUsersController', () => {
  const service = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    resetPassword: jest.fn(),
    setActive: jest.fn(),
    remove: jest.fn(),
  };
  const controller = new AdminUsersController(
    service as unknown as StaffService,
    {} as TeamService,
  );
  const owner = staffUser('OWNER');

  beforeEach(() => jest.resetAllMocks());

  it('passes on who does it, for the access log', async () => {
    const dto = { username: 'an.nv' } as CreateStaffDto;
    await controller.createUser(owner, dto);
    expect(service.create).toHaveBeenCalledWith(owner, dto);
    await controller.updateUser(owner, 'u-1', { fullName: 'An' });
    expect(service.update).toHaveBeenCalledWith(owner, 'u-1', {
      fullName: 'An',
    });
    await controller.resetPassword(owner, 'u-1');
    expect(service.resetPassword).toHaveBeenCalledWith(owner, 'u-1');
  });

  it('locks and unlocks an account', async () => {
    await controller.suspendUser(
      'u-1',
      { isActive: false, reason: 'Left' },
      owner,
    );
    expect(service.setActive).toHaveBeenCalledWith(owner, 'u-1', false, 'Left');
    await controller.suspendUser('u-1', { isActive: true }, owner);
    expect(service.setActive).toHaveBeenCalledWith(
      owner,
      'u-1',
      true,
      undefined,
    );
  });

  it('does not let owners lock or delete themselves', () => {
    expect(() =>
      controller.suspendUser(owner.id, { isActive: false }, owner),
    ).toThrow(ForbiddenException);
    expect(() => controller.deleteUser(owner.id, owner.id)).toThrow(
      ForbiddenException,
    );
    expect(service.setActive).not.toHaveBeenCalled();
    expect(service.remove).not.toHaveBeenCalled();
  });
});
