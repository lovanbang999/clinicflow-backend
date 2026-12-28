import { AccountType, StaffRole } from '@prisma/client';
import { permissionsFor } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';

/** Signed-in people for tests, with the real permissions of their roles. */
export function staffUser(
  roles: StaffRole | StaffRole[],
  overrides: Partial<AuthUser> = {},
): AuthUser {
  const list = [roles].flat();
  return {
    id: `${list[0].toLowerCase()}-1`,
    email: `${list[0].toLowerCase()}@clinic.com`,
    fullName: list[0],
    accountType: AccountType.STAFF,
    roles: list,
    permissions: permissionsFor(AccountType.STAFF, list),
    isPasswordTemp: false,
    ...overrides,
  };
}

export function patientUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'patient-1',
    email: 'patient@example.com',
    fullName: 'Patient',
    accountType: AccountType.PATIENT,
    roles: [],
    permissions: permissionsFor(AccountType.PATIENT, []),
    isPasswordTemp: false,
    ...overrides,
  };
}
