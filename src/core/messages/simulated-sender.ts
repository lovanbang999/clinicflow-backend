import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma/prisma.service';
import type { IMessageSender, OutgoingMessage } from './message-sender';

/** Keeps for a day what it would have sent. Read it at /dev/messages. */
@Injectable()
export class SimulatedSender implements IMessageSender {
  readonly isReal = false;

  constructor(private readonly prisma: PrismaService) {}

  async send(message: OutgoingMessage): Promise<void> {
    const { id = randomUUID(), phone, channel, kind, text } = message;
    await this.prisma.simulatedMessage.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } },
    });
    await this.prisma.simulatedMessage.createMany({
      data: { id, phone, channel, kind, text },
      skipDuplicates: true,
    });
  }
}
