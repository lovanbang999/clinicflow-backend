import { HttpStatus } from '@nestjs/common';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { hasPermission } from './permissions';

const HEALTH_FIELDS = [
  'bloodType',
  'allergies',
  'chronicConditions',
  'familyHistory',
];

/**
 * For forms about a patient. Somebody who cannot see the health fields gets
 * them back empty, and saving that would erase what is on file: so the empty
 * ones are left out, and anything typed in is refused.
 */
export function withoutHealthFields<T extends object>(
  user: AuthUser,
  dto: T,
): T {
  if (hasPermission(user, 'patient.health.edit')) return dto;

  const values = dto as Record<string, unknown>;
  if (HEALTH_FIELDS.some((field) => values[field])) {
    throw new ApiException(
      MessageCodes.PERMISSION_DENIED,
      'You are not allowed to change health information',
      HttpStatus.FORBIDDEN,
    );
  }
  return Object.fromEntries(
    Object.entries(dto).filter(([field]) => !HEALTH_FIELDS.includes(field)),
  ) as T;
}
