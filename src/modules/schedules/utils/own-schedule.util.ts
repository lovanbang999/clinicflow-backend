import { HttpStatus } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import { hasPermission, Permission } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';

/** `schedule.own` reaches only the doctor's own calendar. */
export function mayChangeAnySchedule(
  user: AuthUser,
  ...anyOf: Permission[]
): boolean {
  return hasPermission(user, 'schedule.manage', ...anyOf);
}

export function assertMayChangeSchedule(
  user: AuthUser,
  doctorId: string,
  ...anyOf: Permission[]
): void {
  if (doctorId === user.id || mayChangeAnySchedule(user, ...anyOf)) return;
  throw new ApiException(
    'SCHEDULE.FORBIDDEN',
    'Doctors can only change their own schedule',
    HttpStatus.FORBIDDEN,
  );
}
