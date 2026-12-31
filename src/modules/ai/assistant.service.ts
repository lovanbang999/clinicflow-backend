import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { AiSessionService } from './ai-session.service';
import { assistantPrompt, DANGER_MARK, HEALTH_MARK } from './assistant-prompt';
import {
  AssistantProviders,
  ModelMessage,
  Provider,
} from './assistant-providers';
import { AssistantTools, OfferedTime, TOOLS } from './assistant-tools.service';
import { healthMatter, withoutNumbers } from './health-words';

/** HEALTH and DANGER are fixed texts of the clinic, not words of a model. */
export type ReplyKind = 'ANSWER' | 'HEALTH' | 'DANGER' | 'UNAVAILABLE';

export interface Reply {
  kind: ReplyKind;
  text: string;
  times: OfferedTime[];
}

/** How often a model may ask for data before it has to answer. */
const MAX_TURNS = 5;
/** Enough to understand "and in the afternoon?", no more than needed goes out. */
const HISTORY_PAIRS = 4;

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    private readonly providers: AssistantProviders,
    private readonly tools: AssistantTools,
    private readonly sessions: AiSessionService,
    private readonly settings: AdminSettingsService,
  ) {}

  /** Switched on by the owner, and somebody is there to answer. */
  async isOn(): Promise<boolean> {
    if (!this.providers.list.length) return false;
    return (await this.settings.getFlowSettings()).assistant;
  }

  async chat(
    userId: string,
    message: string,
    {
      sessionId,
      hasReadNotice,
    }: { sessionId?: string; hasReadNotice?: boolean },
  ): Promise<{ sessionId: string; reply: Reply }> {
    if (!(await this.isOn()))
      throw new ApiException(
        'AI.ASSISTANT.OFF',
        'The assistant is switched off',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    if (sessionId) await this.sessions.assertOwn(sessionId, userId);
    else if (!hasReadNotice)
      throw new ApiException(
        'AI.NOTICE_NEEDED',
        'The person has to agree that messages are sent abroad',
      );

    const id = sessionId ?? (await this.sessions.create(userId));
    const reply = await this.answer(message, sessionId);
    await this.sessions.save(id, message, reply);
    return { sessionId: id, reply };
  }

  private async answer(message: string, sessionId?: string): Promise<Reply> {
    const matter = healthMatter(message);
    if (matter) return this.fixed(matter);

    const [clinic, history] = await Promise.all([
      this.settings.getPublicClinic(),
      sessionId
        ? this.sessions.history(sessionId, HISTORY_PAIRS)
        : Promise.resolve<ModelMessage[]>([]),
    ]);
    const start: ModelMessage[] = [
      { role: 'system', content: assistantPrompt(clinic, currentLocale()) },
      ...history.map((one) => ({
        ...one,
        content: withoutNumbers(one.content ?? ''),
      })),
      { role: 'user', content: withoutNumbers(message) },
    ];
    const reply = await this.providers.first((provider) =>
      this.converse(provider, [...start]),
    );
    return reply ?? this.fixed('UNAVAILABLE');
  }

  private async converse(
    provider: Provider,
    messages: ModelMessage[],
  ): Promise<Reply> {
    let times: OfferedTime[] = [];
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const { text, calls } = await this.providers.ask(
        provider,
        messages,
        TOOLS,
      );
      if (!calls.length) {
        if (text.includes(DANGER_MARK)) return this.fixed('DANGER');
        if (text.includes(HEALTH_MARK)) return this.fixed('HEALTH');
        if (!text) throw new Error('empty answer');
        return { kind: 'ANSWER', text, times };
      }
      messages.push({ role: 'assistant', content: text, tool_calls: calls });
      for (const call of calls) {
        const outcome = await this.use(
          call.function.name,
          call.function.arguments,
        );
        if (outcome.times?.length) times = outcome.times;
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(outcome.result),
        });
      }
    }
    throw new Error(`no answer after ${MAX_TURNS} turns`);
  }

  private async use(name: string, json: string) {
    try {
      const args = (JSON.parse(json || '{}') ?? {}) as Record<string, unknown>;
      return await this.tools.run(name, args);
    } catch (error) {
      this.logger.warn(
        `${name}: ${error instanceof Error ? error.message : 'failed'}`,
      );
      return { result: { error: 'The tool failed' } };
    }
  }

  private fixed(kind: Exclude<ReplyKind, 'ANSWER'>): Reply {
    return {
      kind,
      text: translate(currentLocale(), `assistant.${kind}`),
      times: [],
    };
  }
}
