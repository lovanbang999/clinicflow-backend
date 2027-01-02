import type { MessageChannel } from '@prisma/client';
import type { Locale } from 'src/common/i18n/locale';
import type { ZaloTemplate, ZaloValues } from 'src/common/utils/zalo-templates';

export const I_MESSAGE_SENDER = Symbol('I_MESSAGE_SENDER');

/** What a message is for, to find it again. */
export type MessageKind = 'LOGIN_CODE' | ZaloTemplate;

interface Message {
  /** The same one twice is one message. Nothing: it is only sent once. */
  id?: string;
  phone: string;
  /** Never a disease, a specialty or a result: anybody can read a locked phone. */
  text: string;
}

export interface SmsMessage extends Message {
  channel: Extract<MessageChannel, 'SMS'>;
  kind: MessageKind;
}

/** Zalo knows the text already and only gets what is different each time. */
export interface ZaloMessage extends Message {
  channel: Extract<MessageChannel, 'ZALO'>;
  kind: ZaloTemplate;
  locale: Locale;
  values: ZaloValues;
}

export type OutgoingMessage = SmsMessage | ZaloMessage;

/** What waits in connection_jobs until it is sent. */
export type MessagePayload = (
  | Omit<ZaloMessage, 'id'>
  /** Without a channel: written before there was a choice. */
  | (Omit<SmsMessage, 'id' | 'channel'> & { channel?: 'SMS' })
) & {
  /** Afterwards it would only confuse. */
  validUntil: string;
};

/** Messages to patients. Which company sends them is decided in MessagesModule. */
export interface IMessageSender {
  /** The interface says "simulated" while this is false. */
  readonly isReal: boolean;
  send(message: OutgoingMessage): Promise<void>;
}
