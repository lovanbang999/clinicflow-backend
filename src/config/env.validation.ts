import { connectionProblems } from './connections.config';

const REQUIRED_KEYS = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];

/** Stop the app at startup when a setting it cannot run without is missing. */
export function validateEnv(
  env: Record<string, unknown>,
): Record<string, unknown> {
  const required =
    env.NODE_ENV === 'production'
      ? [...REQUIRED_KEYS, 'FRONTEND_URL']
      : REQUIRED_KEYS;
  const missing = required.filter((key) => !env[key]);

  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  }
  const problems = connectionProblems(env);
  if (problems.length > 0) throw new Error(problems.join('. '));
  return env;
}
