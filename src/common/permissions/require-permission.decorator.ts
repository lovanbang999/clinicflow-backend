import { SetMetadata } from '@nestjs/common';
import type { Permission } from './permissions';

export const PERMISSIONS_KEY = 'permissions';

/** The caller needs at least one of these permissions. */
export const RequirePermission = (...anyOf: [Permission, ...Permission[]]) =>
  SetMetadata(PERMISSIONS_KEY, anyOf);

export const ALLOW_TEMPORARY_PASSWORD_KEY = 'allowTemporaryPassword';

/** Stays open to somebody who still has to replace a temporary password. */
export const AllowTemporaryPassword = () =>
  SetMetadata(ALLOW_TEMPORARY_PASSWORD_KEY, true);
