import { ISystemRepository } from 'src/core/database/interfaces/system.repository.interface';
import { VisitDesk } from 'src/core/visits/visit-desk';
import { VisitStore } from 'src/core/visits/visit-store';
import { AuditService } from 'src/modules/access/audit.service';
import { AdminSettingsService } from './admin-settings.service';
import { ClinicProfileController } from './clinic-profile.controller';

describe('ClinicProfileController', () => {
  const findConfigByCategory = jest.fn();
  const controller = new ClinicProfileController(
    new AdminSettingsService(
      { findConfigByCategory } as unknown as ISystemRepository,
      {} as VisitStore,
      {} as VisitDesk,
      {} as AuditService,
    ),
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
});
