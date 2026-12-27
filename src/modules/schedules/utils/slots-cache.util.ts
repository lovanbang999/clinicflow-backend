import { format } from 'date-fns';
import { RedisService } from 'src/core/redis/redis.service';

export const SLOTS_CACHE_PREFIX = 'cache:slots';

/**
 * Drop cached available slots of a doctor, for one date or for every date.
 * `RedisService` logs its own failures, so a cache problem never fails the caller.
 */
export async function invalidateDoctorSlotsCache(
  redisService: RedisService,
  doctorId: string,
  date?: string | Date,
): Promise<void> {
  if (!redisService.isReady()) return;

  const day = date instanceof Date ? format(date, 'yyyy-MM-dd') : date;
  const pattern = [SLOTS_CACHE_PREFIX, doctorId, ...(day ? [day] : []), '*'];
  await redisService.delPattern(pattern.join(':'));
}
