import { Id, Text, Yes } from 'src/common/dto/fields';

export class ChatDto {
  @Text({ max: 1000 })
  message: string;

  @Id({ optional: true, description: 'Goes on with this conversation' })
  sessionId?: string;

  @Yes({
    optional: true,
    description: 'Needed to begin: they know that messages are sent abroad',
  })
  hasReadNotice?: boolean;
}
