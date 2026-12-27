import { ThrottlerModuleOptions } from '@nestjs/throttler';

/** Limits per IP address. */
export const throttlerConfig: ThrottlerModuleOptions = [
  { name: 'short', ttl: 1000, limit: 10 },
  { name: 'medium', ttl: 60000, limit: 100 },
];
