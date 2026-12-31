import {
  I_ACCESS_REPOSITORY,
  IAccessRepository,
} from 'src/core/database/interfaces/access.repository.interface';
import { AuditService } from '../audit.service';
import { FamilyService } from '../family.service';
import { PatientAccessService } from '../patient-access.service';

/**
 * The real access rules on a fake database, in which nobody treats anybody and
 * there is no emergency access until a test says so.
 */
export function fakeAccess() {
  const repository = {
    isInCareOf: jest.fn().mockResolvedValue(false),
    hasActiveEmergencyAccess: jest.fn().mockResolvedValue(false),
    mayOpenAsPatient: jest.fn().mockResolvedValue(false),
    addAuditLog: jest.fn().mockResolvedValue(undefined),
  } satisfies Partial<Record<keyof IAccessRepository, jest.Mock>>;
  /** Everybody is a relative, until a test says otherwise. */
  const family = { mayBookFor: jest.fn().mockResolvedValue(true) };
  const auditService = new AuditService(
    repository as unknown as IAccessRepository,
  );
  return {
    repository,
    family,
    patientAccess: new PatientAccessService(
      repository as unknown as IAccessRepository,
      auditService,
    ),
    /** What was written to the access log. */
    logged: () =>
      repository.addAuditLog.mock.calls.map(
        ([entry]: [{ action: string }]) => entry.action,
      ),
    providers: [
      PatientAccessService,
      AuditService,
      { provide: FamilyService, useValue: family },
      { provide: I_ACCESS_REPOSITORY, useValue: repository },
    ],
  };
}
