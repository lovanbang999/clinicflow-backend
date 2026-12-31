import { Inject, Injectable } from '@nestjs/common';
import { ConnectionJob } from '@prisma/client';
import { providerOf } from 'src/config/connections.config';
import {
  RefusedError,
  UnreachableError,
} from 'src/core/connections/connection-errors';
import type { SentBack } from 'src/core/connections/providers';
import {
  I_MESSAGE_SENDER,
  IMessageSender,
} from 'src/core/messages/message-sender';
import type { MessagePayload } from 'src/core/messages/message-sender';
import type { JobHandler } from './connection-worker';

/** After this many tries Zalo is down, and SMS is better than waiting. */
const ZALO_TRIES = 3;

/**
 * Messages that may wait. By Zalo if the patient chose it, and by SMS when Zalo
 * says no: most often there is no account with this number. Sign-in codes go at
 * once and always by SMS, see PhoneCodeService.
 */
@Injectable()
export class MessageHandler implements JobHandler {
  readonly isConnected = providerOf('MESSAGE') !== 'none';

  constructor(
    @Inject(I_MESSAGE_SENDER) private readonly sender: IMessageSender,
  ) {}

  async handle({ id, payload, attempts }: ConnectionJob): Promise<SentBack> {
    const { validUntil, ...message } = payload as unknown as MessagePayload;
    if (new Date(validUntil) <= new Date()) throw new RefusedError('TOO_LATE');
    let answer: string | undefined;
    if (message.channel === 'ZALO') {
      try {
        await this.sender.send({ ...message, id });
        return { externalRef: 'ZALO' };
      } catch (error) {
        const isDown =
          error instanceof UnreachableError && attempts >= ZALO_TRIES;
        if (!isDown && !(error instanceof RefusedError)) throw error;
        answer = `Zalo: ${error.answer ?? error.message}`;
      }
    }
    const { phone, kind, text } = message;
    await this.sender.send({
      id: answer ? `${id}:SMS` : id,
      channel: 'SMS',
      phone,
      kind,
      text,
    });
    return { externalRef: 'SMS', answer };
  }
}
