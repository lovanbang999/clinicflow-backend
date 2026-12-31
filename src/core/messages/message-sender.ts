export const I_MESSAGE_SENDER = Symbol('I_MESSAGE_SENDER');

/** What a message is for, to find it again. */
export type MessageKind = 'LOGIN_CODE';

export interface OutgoingMessage {
  phone: string;
  kind: MessageKind;
  /** Never a disease, a specialty or a result: anybody can read a locked phone. */
  text: string;
}

/** Text messages to patients. Which company sends them is decided in MessagesModule. */
export interface IMessageSender {
  /** The interface says "simulated" while this is false. */
  readonly isReal: boolean;
  send(message: OutgoingMessage): Promise<void>;
}
