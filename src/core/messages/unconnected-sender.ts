import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { IMessageSender } from './message-sender';

/** The place for a real provider. Until there is one, it says so instead of losing messages. */
@Injectable()
export class UnconnectedSender implements IMessageSender {
  readonly isReal = true;

  send(): Promise<void> {
    throw new ApiException(
      'MESSAGE.NOT_CONNECTED',
      'No text message provider is connected',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
