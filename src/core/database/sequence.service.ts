import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class SequenceService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Generates the next atomic sequence number for a given key.
   * This ensures there are no race conditions when generating unique codes.
   *
   * Inside a transaction, pass its client: a second connection from there can
   * use up the pool, and every payment then waits for the others.
   */
  async generateNextSequence(
    key: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    try {
      const result = await client.sequenceCounter.upsert({
        where: { key },
        create: { key, value: 1 },
        update: { value: { increment: 1 } },
      });
      return result.value;
    } catch (error) {
      // A failed statement ends a PostgreSQL transaction, so only retry outside one
      if (
        client === this.prisma &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Fallback if upsert failed due to race condition on insert
        const result = await this.prisma.sequenceCounter.update({
          where: { key },
          data: { value: { increment: 1 } },
        });
        return result.value;
      }
      throw error;
    }
  }

  /** Move an existing counter forward to `value`; it never goes backwards. */
  async raiseSequenceTo(key: string, value: number): Promise<void> {
    await this.prisma.sequenceCounter.updateMany({
      where: { key, value: { lt: value } },
      data: { value },
    });
  }
}
