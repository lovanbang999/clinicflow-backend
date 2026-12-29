export type ErrorParams = Record<string, string | number>;

/**
 * The body of a Nest exception with a code the interface can translate:
 *
 *   throw new ConflictException(coded('EMR.ORDER_STARTED', 'Already in progress'));
 *
 * The English text is for the log and for whoever calls the API by hand.
 */
export function coded(
  messageCode: string,
  message: string,
  params?: ErrorParams,
) {
  return { messageCode, message, ...(params && { params }) };
}
