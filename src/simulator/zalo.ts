import {
  ZALO_GAPS,
  ZALO_MAX_VALUE,
  ZALO_TEMPLATES,
} from '../common/utils/zalo-templates';
import { refuse } from './state';

const APPROVED = Object.values(ZALO_TEMPLATES).flatMap((one) =>
  Object.values<string>(one),
);

/**
 * As strict as Zalo: an approved message, every gap filled, nothing else. The
 * mode "refuse" is a phone number without a Zalo account.
 */
export function zaloMessage(body: object): object {
  const { id, template, values } = body as {
    id?: string;
    template?: string;
    values?: Record<string, unknown>;
  };
  if (!id) refuse('The message has no id');
  if (!APPROVED.includes(template ?? '')) refuse('This template is unknown');
  const given = Object.entries(values ?? {});
  const isRight =
    given.length === ZALO_GAPS.length &&
    given.every(
      ([name, value]) =>
        (ZALO_GAPS as readonly string[]).includes(name) &&
        typeof value === 'string' &&
        value.length > 0 &&
        value.length <= ZALO_MAX_VALUE,
    );
  if (!isRight) refuse('The values do not fit the template');
  return {};
}
