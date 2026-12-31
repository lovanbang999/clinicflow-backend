import { HttpStatus, Injectable } from '@nestjs/common';
import { AiMessageRole, Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import type { ModelMessage } from './assistant-providers';
import type { Reply } from './assistant.service';
import { healthMatter } from './health-words';

/** The conversations of one person. They stay here and can be deleted. */
@Injectable()
export class AiSessionService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string): Promise<string> {
    const { id } = await this.prisma.aiChatSession.create({
      data: { userId, modelName: 'assistant' },
      select: { id: true },
    });
    return id;
  }

  async assertOwn(id: string, userId: string): Promise<void> {
    if (!(await this.prisma.aiChatSession.count({ where: { id, userId } })))
      throw this.notFound();
  }

  /** The question and its answer. */
  async save(sessionId: string, message: string, reply: Reply): Promise<void> {
    const now = Date.now();
    await this.prisma.aiChatMessage.createMany({
      data: [
        {
          sessionId,
          role: AiMessageRole.USER,
          content: message,
          createdAt: new Date(now),
        },
        {
          sessionId,
          role: AiMessageRole.MODEL,
          content: reply.text,
          toolOutput: {
            kind: reply.kind,
            times: reply.times,
          } as unknown as Prisma.InputJsonObject,
          createdAt: new Date(now + 1),
        },
      ],
    });
  }

  /**
   * The last questions with their answers. What was about health stays here:
   * it may not reach a provider later as part of the history either.
   */
  async history(sessionId: string, pairs: number): Promise<ModelMessage[]> {
    const rows = await this.prisma.aiChatMessage.findMany({
      where: { sessionId, role: { not: AiMessageRole.TOOL } },
      orderBy: { createdAt: 'desc' },
      take: pairs * 2,
      select: { role: true, content: true, toolOutput: true },
    });
    return rows.reverse().flatMap((reply, index) => {
      const question = rows[index - 1];
      const { kind } = (reply.toolOutput ?? {}) as unknown as Partial<Reply>;
      return reply.role === AiMessageRole.MODEL &&
        kind === 'ANSWER' &&
        question?.role === AiMessageRole.USER &&
        !healthMatter(question.content)
        ? [
            { role: 'user', content: question.content },
            { role: 'assistant', content: reply.content },
          ]
        : [];
    });
  }

  async list(userId: string) {
    const rows = await this.prisma.aiChatSession.findMany({
      where: { userId, messages: { some: {} } },
      orderBy: { startedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        startedAt: true,
        messages: {
          where: { role: AiMessageRole.USER },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { content: true },
        },
      },
    });
    return rows.map(({ id, startedAt, messages }) => ({
      id,
      startedAt,
      firstMessage: messages[0]?.content ?? '',
    }));
  }

  async one(id: string, userId: string) {
    const session = await this.prisma.aiChatSession.findFirst({
      where: { id, userId },
      select: {
        id: true,
        startedAt: true,
        messages: {
          where: { role: { not: AiMessageRole.TOOL } },
          orderBy: { createdAt: 'asc' },
          select: { id: true, role: true, content: true, toolOutput: true },
        },
      },
    });
    if (!session) throw this.notFound();
    return {
      id: session.id,
      startedAt: session.startedAt,
      messages: session.messages.map(({ toolOutput, ...message }) => {
        const extra = (toolOutput ?? {}) as unknown as Partial<Reply>;
        return {
          ...message,
          kind: extra.kind ?? 'ANSWER',
          times: extra.times ?? [],
        };
      }),
    };
  }

  async remove(id: string, userId: string): Promise<void> {
    const { count } = await this.prisma.aiChatSession.deleteMany({
      where: { id, userId },
    });
    if (!count) throw this.notFound();
  }

  private notFound() {
    return new ApiException(
      'AI.SESSION.NOT_FOUND',
      'Session not found or access denied',
      HttpStatus.NOT_FOUND,
    );
  }
}
