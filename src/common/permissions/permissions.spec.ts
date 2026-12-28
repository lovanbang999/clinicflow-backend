import { StaffRole } from '@prisma/client';
import { patientUser, staffUser } from '../testing/auth-user';
import {
  LICENSED_ROLES,
  permissionsBesidesDoctor,
  ROLE_PERMISSIONS,
} from './permissions';

describe('role permissions', () => {
  const medical = [
    'emr.read',
    'emr.write',
    'vitals.read',
    'allergy.read',
    'result.read',
    'prescription.read',
  ] as const;

  it.each(['OWNER', 'RECEPTIONIST', 'CASHIER'] as const)(
    'keeps medical data from a %s',
    (role) => {
      for (const permission of medical) {
        expect(ROLE_PERMISSIONS[role]).not.toContain(permission);
      }
    },
  );

  it('shows the revenue only to the owner, and not to the clinical lead', () => {
    const readers = Object.values(StaffRole).filter((role) =>
      ROLE_PERMISSIONS[role].includes('report.revenue'),
    );
    expect(readers).toEqual(['OWNER']);
    expect(ROLE_PERMISSIONS.CLINICAL_LEAD).not.toContain('invoice.read');
  });

  it('adds up the roles of one person', () => {
    const { permissions } = staffUser(['RECEPTIONIST', 'CASHIER']);
    expect(permissions).toEqual(
      expect.arrayContaining(['appointment.manage', 'payment.collect']),
    );
    expect(new Set(permissions).size).toBe(permissions.length);
  });

  it('counts only the other roles for a patient of somebody else', () => {
    expect(permissionsBesidesDoctor(staffUser('DOCTOR'))).toEqual([]);
    expect(
      permissionsBesidesDoctor(staffUser(['DOCTOR', 'RECEPTIONIST'])),
    ).toEqual(staffUser('RECEPTIONIST').permissions);
    expect(permissionsBesidesDoctor(patientUser())).toEqual(
      patientUser().permissions,
    );
  });

  it('knows which roles need a practising certificate', () => {
    expect([...LICENSED_ROLES].sort()).toEqual([
      'CLINICAL_LEAD',
      'DOCTOR',
      'NURSE',
      'TECHNICIAN',
    ]);
  });
});
