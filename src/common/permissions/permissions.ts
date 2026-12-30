import { AccountType, StaffRole } from '@prisma/client';

/**
 * Everything a signed-in person can be allowed to do, one entry per task.
 * An endpoint names the permission it needs with @RequirePermission; which
 * roles hold it is decided only here.
 */
export const PERMISSIONS = [
  // Every account
  'account.self', // own profile, password, notifications
  // Patients
  'care.self', // book visits and read their own record and invoices
  // Appointments and the waiting room
  'appointment.read',
  'appointment.manage',
  'visit.checkin',
  'visit.examine',
  'queue.read',
  'queue.manage',
  // People registered at the clinic
  'patient.list',
  'patient.contact', // phone, email, address, national ID, insurance number
  'patient.edit',
  'patient.health.edit', // allergies and long-term conditions on the profile
  'patient.export',
  // Medical records
  'emr.read', // for doctors: only patients in their care, see PatientAccessService
  'emr.read.all',
  'emr.write',
  'emr.sign',
  'vitals.read',
  'vitals.write', // and the question about allergies
  'allergy.read',
  'order.read',
  'order.create',
  'result.read',
  'result.write',
  'prescription.read',
  'prescription.write',
  'prescription.dispense',
  'emergency.open',
  'emergency.review',
  'audit.read',
  // Money
  'invoice.read',
  'invoice.edit',
  'payment.collect',
  'discount.approve', // more than the cashier may give, see FlowConfig
  // Running the clinic
  'catalog.edit', // services, medicines, rooms and what they cost
  'staff.manage',
  'settings.edit',
  'schedule.read',
  'schedule.own',
  'schedule.manage',
  'timeoff.approve',
  // Figures
  'report.own',
  'report.frontdesk',
  'report.cashdesk',
  'report.revenue',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PATIENT_PERMISSIONS: readonly Permission[] = [
  'account.self',
  'care.self',
];

export const ROLE_PERMISSIONS: Record<StaffRole, readonly Permission[]> = {
  RECEPTIONIST: [
    'account.self',
    'appointment.read',
    'appointment.manage',
    'visit.checkin',
    'queue.read',
    'queue.manage',
    'patient.list',
    'patient.contact',
    'patient.edit',
    'order.read',
    'schedule.read',
    'report.frontdesk',
  ],
  CASHIER: [
    'account.self',
    'appointment.read',
    'order.read',
    'invoice.read',
    'invoice.edit',
    'payment.collect',
    // Until the pharmacy has its own screen, paying for medicine also hands it out
    'prescription.dispense',
    'report.cashdesk',
  ],
  NURSE: [
    'account.self',
    'appointment.read',
    'queue.read',
    'vitals.read',
    'vitals.write',
    'allergy.read',
    'order.read',
    'schedule.read',
  ],
  DOCTOR: [
    'account.self',
    'appointment.read',
    'visit.examine',
    'queue.read',
    'patient.contact',
    'emr.read',
    'emr.write',
    'emr.sign',
    'vitals.read',
    'vitals.write',
    'allergy.read',
    'order.read',
    'order.create',
    'result.read',
    'result.write',
    'prescription.read',
    'prescription.write',
    'emergency.open',
    'schedule.read',
    'schedule.own',
    'report.own',
  ],
  TECHNICIAN: ['account.self', 'order.read', 'result.read', 'result.write'],
  PHARMACIST: [
    'account.self',
    'allergy.read',
    'prescription.read',
    'prescription.dispense',
  ],
  CLINICAL_LEAD: [
    'account.self',
    'appointment.read',
    'patient.list',
    'patient.contact',
    'patient.edit',
    'patient.health.edit',
    'patient.export',
    'emr.read',
    'emr.read.all',
    'vitals.read',
    'allergy.read',
    'order.read',
    'result.read',
    'prescription.read',
    'emergency.review',
    'audit.read',
  ],
  OWNER: [
    'account.self',
    'catalog.edit',
    'staff.manage',
    'settings.edit',
    'schedule.read',
    'schedule.manage',
    'timeoff.approve',
    'discount.approve',
    'report.revenue',
  ],
};

/** These roles must have a practising certificate on file. */
export const LICENSED_ROLES: readonly StaffRole[] = [
  StaffRole.DOCTOR,
  StaffRole.NURSE,
  StaffRole.TECHNICIAN,
  StaffRole.CLINICAL_LEAD,
];

/** Somebody with several roles may do what any one of them may do. */
export function permissionsFor(
  accountType: AccountType,
  roles: readonly StaffRole[],
): Permission[] {
  if (accountType === AccountType.PATIENT) return [...PATIENT_PERMISSIONS];
  return [...new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]))];
}

/** What a doctor may still do for a patient who is not in their care. */
export function permissionsBesidesDoctor(user: {
  accountType: AccountType;
  roles: readonly StaffRole[];
}): Permission[] {
  return permissionsFor(
    user.accountType,
    user.roles.filter((role) => role !== StaffRole.DOCTOR),
  );
}

export function hasPermission(
  user: { permissions: readonly Permission[] } | undefined,
  ...anyOf: Permission[]
): boolean {
  return !!user && anyOf.some((p) => user.permissions.includes(p));
}
