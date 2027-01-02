import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ZALO_TEMPLATES } from 'src/common/utils/zalo-templates';
import { callSimulator } from '../connections/simulated-providers';
import type { OutgoingMessage } from './message-sender';
import { SimulatedSender } from './simulated-sender';

/**
 * Sends to the simulated server, which can be slow or refuse, and then puts the
 * message into the same inbox. The way a real company is connected.
 */
@Injectable()
export class ServerSender extends SimulatedSender {
  override async send(message: OutgoingMessage): Promise<void> {
    const { id = randomUUID(), phone } = message;
    const [path, body] =
      message.channel === 'ZALO'
        ? [
            '/zalo',
            {
              id,
              phone,
              template: ZALO_TEMPLATES[message.kind][message.locale],
              values: message.values,
            },
          ]
        : ['/messages', { id, phone, kind: message.kind, text: message.text }];
    await callSimulator(path, { body, timeoutMs: 5_000 });
    await super.send({ ...message, id });
  }
}
