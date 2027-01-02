const DEFAULT_FRONTEND_URL = 'http://localhost:3000';

/** `FRONTEND_URL` may hold several comma-separated origins. */
export function getFrontendOrigins(
  frontendUrl: string | undefined = process.env.FRONTEND_URL,
): string[] {
  const origins = (frontendUrl ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return origins.length > 0 ? origins : [DEFAULT_FRONTEND_URL];
}

/** Absolute link into the frontend, based on the first configured origin. */
export function buildFrontendUrl(path: string, frontendUrl?: string): string {
  return `${getFrontendOrigins(frontendUrl)[0]}${path}`;
}
