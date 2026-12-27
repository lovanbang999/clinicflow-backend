import { Injectable, Logger } from '@nestjs/common';
import { Subscriber } from 'rxjs';
import {
  ToolExecutorFn,
  OpenAiMessage,
  OpenAiTool,
  OpenAiToolCall,
  convertToOpenAiTools,
  FallbackHistoryMessage,
  buildFallbackMessages,
  runFallbackConversation,
} from './ai-fallback.utils';
import { ConfigService } from '@nestjs/config';

type GroqResponse = {
  choices?: Array<{
    message?: {
      role: string;
      content: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }>;
};

@Injectable()
export class GroqAdapter {
  private readonly logger = new Logger(GroqAdapter.name);
  private readonly apiKey?: string;
  private readonly model = 'llama-3.3-70b-versatile';

  constructor(configService: ConfigService) {
    this.apiKey = configService.get<string>('GROQ_API_KEY');
  }

  async processFallbackChat(
    historyMessages: FallbackHistoryMessage[],
    userMessage: string,
    subscriber: Subscriber<unknown>,
    executeTool?: ToolExecutorFn,
    patientId?: string,
    userId?: string,
  ): Promise<void> {
    if (!this.apiKey) {
      throw new Error('GROQ_API_KEY not configured');
    }

    this.logger.log('Fallback to Groq AI...');

    const messages = buildFallbackMessages(historyMessages, userMessage);
    const tools = executeTool ? convertToOpenAiTools() : undefined;

    await runFallbackConversation({
      messages,
      subscriber,
      executeTool,
      patientId,
      userId,
      ask: async () => {
        const data = await this.callGroq(messages, tools);
        const reply = data.choices?.[0]?.message;
        return { text: reply?.content ?? '', toolCalls: reply?.tool_calls };
      },
    });
  }

  private async callGroq(
    messages: OpenAiMessage[],
    tools?: OpenAiTool[],
  ): Promise<GroqResponse> {
    const body: Record<string, unknown> = { model: this.model, messages };
    if (tools && tools.length > 0) {
      body.tools = tools;
    }

    const response = await fetch(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );

    if (!response.ok) {
      throw new Error(`Groq API error: ${response.status}`);
    }

    return response.json() as Promise<GroqResponse>;
  }
}
