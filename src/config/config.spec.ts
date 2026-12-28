import { validateEnv } from './env.validation';
import { buildFrontendUrl, getFrontendOrigins } from './frontend.config';

describe('config', () => {
  const env = {
    DATABASE_URL: 'postgresql://db',
    JWT_SECRET: 'a',
    JWT_REFRESH_SECRET: 'b',
  };

  it('returns a valid environment unchanged', () => {
    expect(validateEnv(env)).toBe(env);
  });

  it('lists every missing variable', () => {
    expect(() => validateEnv({ DATABASE_URL: 'postgresql://db' })).toThrow(
      'Missing environment variables: JWT_SECRET, JWT_REFRESH_SECRET',
    );
  });

  it('requires FRONTEND_URL in production only', () => {
    expect(() => validateEnv({ ...env, NODE_ENV: 'production' })).toThrow(
      'FRONTEND_URL',
    );
  });

  it('builds links from the first of several origins', () => {
    const urls = 'https://a.vn, https://b.vn';
    expect(getFrontendOrigins(urls)).toEqual(['https://a.vn', 'https://b.vn']);
    expect(buildFrontendUrl('/login', urls)).toBe('https://a.vn/login');
  });
});
