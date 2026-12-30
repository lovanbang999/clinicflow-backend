import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from 'src/core/redis/redis.service';

const LISTS = ['cache:services:list:*', 'cache:doctors:public:*'];

/** Public lists are kept for hours: whoever changes the catalogue clears them. */
@Injectable()
export class CatalogueCache {
  private readonly logger = new Logger(CatalogueCache.name);

  constructor(private readonly redis: RedisService) {}

  async clear(): Promise<void> {
    if (!this.redis.isReady()) return;
    await Promise.all(LISTS.map((list) => this.redis.delPattern(list))).catch(
      (error) => this.logger.error('Old lists stay until they expire', error),
    );
  }
}
