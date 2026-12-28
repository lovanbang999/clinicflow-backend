import { RateLimitGuard } from './rate-limit.guard';

describe('RateLimitGuard', () => {
  const tracker = (req: object) =>
    (
      RateLimitGuard.prototype as unknown as {
        getTracker: (req: object) => Promise<string>;
      }
    ).getTracker(req);

  it('counts people behind one address separately', async () => {
    const ip = '10.0.0.1';
    expect(await tracker({ ip, user: { id: 'a' } })).toBe('user:a');
    expect(await tracker({ ip, user: { id: 'b' } })).toBe('user:b');
  });

  it('counts by address without a session', async () => {
    expect(await tracker({ ip: '10.0.0.1' })).toBe('10.0.0.1');
  });
});
