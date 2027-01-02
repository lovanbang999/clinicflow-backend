import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
  /** Gemini signs its calls here and wants them back unchanged. */
  extra_content?: unknown;
}

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolDeclaration {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface Provider {
  name: string;
  url: string;
  key: string;
  model: string;
}

const TIMEOUT_MS = 15_000;

/**
 * Google, Groq and Cloudflare all accept the same chat request, so one function
 * serves the three. Models are retired about once a year: a newer name can be
 * set in the environment without touching the code.
 */
@Injectable()
export class AssistantProviders {
  private readonly logger = new Logger(AssistantProviders.name);
  /** In the order they are tried. The ones without a key are left out. */
  readonly list: Provider[];

  constructor(config: ConfigService) {
    // The values of .env.example are not keys
    const get = (name: string) => {
      const value = config.get<string>(name)?.trim();
      return value && !value.startsWith('your_') ? value : undefined;
    };
    const account = get('CLOUDFLARE_ACCOUNT_ID');
    const google = {
      name: 'Google',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: get('GEMINI_MODEL') ?? 'gemini-3.8-flash',
    };
    this.list = [
      { ...google, key: get('GEMINI_API_KEY') },
      { ...google, key: get('GEMINI_API_KEY_2') },
      { ...google, key: get('GEMINI_API_KEY_3') },
      {
        name: 'Groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        model: get('GROQ_MODEL') ?? 'openai/gpt-oss-120b',
        key: get('GROQ_API_KEY'),
      },
      {
        name: 'Cloudflare',
        url: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
        model:
          get('CLOUDFLARE_MODEL') ?? '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        key: account && get('CLOUDFLARE_API_TOKEN'),
      },
    ].filter((provider): provider is Provider => !!provider.key);
  }

  async ask(
    { name, url, key, model }: Provider,
    messages: ModelMessage[],
    tools: ToolDeclaration[],
  ): Promise<{ text: string; calls: ToolCall[] }> {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, messages, tools }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      // The body may repeat the message, so only the status is kept
      throw new Error(`${name} answered ${response.status}`);
    }
    const body = (await response.json()) as {
      choices?: { message?: { content?: unknown; tool_calls?: ToolCall[] } }[];
    };
    const reply = body.choices?.[0]?.message;
    return {
      text: typeof reply?.content === 'string' ? reply.content.trim() : '',
      calls: reply?.tool_calls ?? [],
    };
  }

  /** One after the other, until one of them gets the whole answer. */
  async first<T>(attempt: (provider: Provider) => Promise<T>) {
    for (const provider of this.list) {
      try {
        return await attempt(provider);
      } catch (error) {
        this.logger.warn(
          `${provider.name}: ${error instanceof Error ? error.message : 'failed'}`,
        );
      }
    }
    return null;
  }
}
