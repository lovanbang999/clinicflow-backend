import { ThrottlerModuleOptions } from '@nestjs/throttler';

/**
 * Limits per signed-in person, or per IP address without a session: see
 * RateLimitGuard. One screen can send more than ten requests at once.
 */
export const throttlerConfig: ThrottlerModuleOptions = [
  { name: 'short', ttl: 1000, limit: 30 },
  { name: 'medium', ttl: 60000, limit: 300 },
];
