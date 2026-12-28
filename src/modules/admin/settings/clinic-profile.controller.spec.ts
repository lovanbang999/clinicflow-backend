import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { RolesGuard } from 'src/core/guards/roles.guard';
import { ISystemRepository } from 'src/core/database/interfaces/system.repository.interface';
import { AdminSettingsService } from './admin-settings.service';
import { ClinicProfileController } from './clinic-profile.controller';

describe('ClinicProfileController', () => {
  const findConfigByCategory = jest.fn();
  const controller = new ClinicProfileController(
    new AdminSettingsService({
      findConfigByCategory,
    } as unknown as ISystemRepository),
  );

  it('returns only the details printed on documents', async () => {
    findConfigByCategory.mockResolvedValue([
      { key: 'clinic.name', value: 'Legal Name Ltd', dataType: 'string' },
      { key: 'clinic.phone', value: '0900', dataType: 'string' },
      { key: 'clinic.internalNote', value: 'secret', dataType: 'string' },
    ]);

    await expect(controller.getClinicProfile()).resolves.toEqual({
      name: 'Legal Name Ltd',
      phone: '0900',
    });
    expect(findConfigByCategory).toHaveBeenCalledWith('CLINIC');
  });

  it.each(Object.values(UserRole))('can be read by %s', (role) => {
    const context = {
      getHandler: () =>
        Object.getOwnPropertyDescriptor(
          ClinicProfileController.prototype,
          'getClinicProfile',
        )?.value as unknown,
      getClass: () => ClinicProfileController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
    } as unknown as ExecutionContext;
    expect(new RolesGuard(new Reflector()).canActivate(context)).toBe(true);
  });
});
