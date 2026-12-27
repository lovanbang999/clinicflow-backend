import { Injectable, Logger } from '@nestjs/common';
import { Subscriber } from 'rxjs';
import {
  OpenAiMessage,
  OpenAiToolCall,
  ToolExecutorFn,
  CloudflareTool,
  convertToCloudflareTools,
  FallbackHistoryMessage,
  buildFallbackMessages,
  runFallbackConversation,
} from './ai-fallback.utils';
import { ConfigService } from '@nestjs/config';

type CloudflareResponse = {
  result?: { response?: string; tool_calls?: OpenAiToolCall[] };
};

@Injectable()
export class CloudflareAdapter {
  private readonly logger = new Logger(CloudflareAdapter.name);
  private readonly accountId?: string;
  private readonly apiToken?: string;
  private readonly model = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

  constructor(configService: ConfigService) {
    this.accountId = configService.get<string>('CLOUDFLARE_ACCOUNT_ID');
    this.apiToken = configService.get<string>('CLOUDFLARE_API_TOKEN');
  }

  async processFallbackChat(
    historyMessages: FallbackHistoryMessage[],
    userMessage: string,
    subscriber: Subscriber<unknown>,
    executeTool?: ToolExecutorFn,
    patientId?: string,
    userId?: string,
  ): Promise<void> {
    if (!this.accountId || !this.apiToken) {
      this.logger.warn('Cloudflare credentials not configured.');
      subscriber.next({
        data: {
          text: 'Hệ thống AI hiện đang xử lý quá nhiều yêu cầu. Vui lòng thử lại sau ít phút hoặc liên hệ trực tiếp tổng đài.',
        },
      });
      subscriber.complete();
      return;
    }

    try {
      this.logger.log('Fallback to Cloudflare AI...');

      const messages = buildFallbackMessages(historyMessages, userMessage);
      const tools = executeTool ? convertToCloudflareTools() : undefined;

      await runFallbackConversation({
        messages,
        subscriber,
        executeTool,
        patientId,
        userId,
        ask: async () => {
          const { result } = await this.askWithToolFallback(messages, tools);
          return {
            text: result?.response ?? '',
            toolCalls: result?.tool_calls,
          };
        },
      });
    } catch (error) {
      this.logger.error('Cloudflare fallback failed:', error);
      subscriber.next({
        data: {
          text: 'Hệ thống tư vấn tự động hiện đang bảo trì. Vui lòng để lại số điện thoại để trung tâm tư vấn trực tiếp.',
        },
      });
      subscriber.complete();
    }
  }

  /** Some requests are rejected with a 400 when tools are attached; retry without them. */
  private async askWithToolFallback(
    messages: OpenAiMessage[],
    tools?: CloudflareTool[],
  ): Promise<CloudflareResponse> {
    try {
      return await this.callCloudflare(messages, tools);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('400') || !tools?.length) throw err;

      this.logger.warn('Cloudflare 400 with tools — retrying without tools');
      return this.callCloudflare(messages, undefined);
    }
  }

  private async callCloudflare(
    messages: OpenAiMessage[],
    tools?: CloudflareTool[],
  ): Promise<CloudflareResponse> {
    const body: Record<string, unknown> = { messages };
    if (tools && tools.length > 0) {
      body.tools = tools;
    }

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${this.model}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );

    if (!response.ok) {
      throw new Error(`Cloudflare API error: ${response.status}`);
    }

    return response.json() as Promise<CloudflareResponse>;
  }
}
