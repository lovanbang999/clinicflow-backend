const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Text for a printed page. Anything that is not text prints as nothing. */
export const html = (value: unknown): string =>
  (typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : ''
  ).replace(/[&<>"']/g, (c) => ENTITIES[c]);
