import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Counts per person, because everybody in the clinic shares one IP address.
 * Has to run after JwtAuthGuard: only a checked token may name the person.
 */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  protected getTracker(req: {
    user?: { id: string };
    ip: string;
  }): Promise<string> {
    return Promise.resolve(req.user ? `user:${req.user.id}` : req.ip);
  }
}
