import { currentLocale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import { Subscriber } from 'rxjs';
import { CHATBOT_TOOLS, GEMINI_SYSTEM_PROMPT } from './ai.provider';

export type OpenAiTool = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type OpenAiToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

export type OpenAiMessage = {
  role: string;
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
};

export type ToolExecutorFn = (
  name: string,
  args: Record<string, unknown>,
  patientId: string,
  userId?: string,
) => Promise<unknown>;

export type CloudflareTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

/**
 * Helper to recursively convert a GenAI Type schema definition into
 * a standard JSON Schema structure required by OpenAI-compatible APIs.
 */
export function convertSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const s = schema as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  if (s.type) {
    result.type = (s.type as string).toLowerCase();
  }
  if (s.description) {
    result.description = s.description;
  }
  if (s.required) {
    result.required = s.required;
  }
  if (s.enum) {
    result.enum = s.enum;
  }

  if (s.properties && typeof s.properties === 'object') {
    const props: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(
      s.properties as Record<string, unknown>,
    )) {
      props[key] = convertSchema(val);
    }
    result.properties = props;
  }

  if (s.items) {
    result.items = convertSchema(s.items);
  }
  return result;
}

/**
 * Converts Google GenAI tool declarations to standard OpenAI Tool format.
 */
export function convertToOpenAiTools(): OpenAiTool[] {
  const declarations = CHATBOT_TOOLS[0]?.functionDeclarations ?? [];
  return (
    declarations as Array<{
      name: string;
      description?: string;
      parameters?: unknown;
    }>
  ).map((fn) => ({
    type: 'function',
    function: {
      name: fn.name,
      description: fn.description ?? '',
      parameters: convertSchema(fn.parameters),
    },
  }));
}

/**
 * Converts Google GenAI tool declarations to Cloudflare specific Tool format.
 */
export function convertToCloudflareTools(): CloudflareTool[] {
  const declarations = CHATBOT_TOOLS[0]?.functionDeclarations ?? [];
  return (
    declarations as Array<{
      name: string;
      description?: string;
      parameters?: unknown;
    }>
  ).map((fn) => ({
    name: fn.name,
    description: fn.description ?? '',
    parameters: convertSchema(fn.parameters),
  }));
}

/**
 * Executes a list of tool calls triggered by the LLM, logs input/output,
 * and appends the result messages back into the message history.
 */
export async function handleToolCalls(
  toolCalls: OpenAiToolCall[],
  executeTool: ToolExecutorFn,
  patientId: string,
  userId: string | undefined,
  messages: OpenAiMessage[],
): Promise<void> {
  await Promise.all(
    toolCalls.map(async (tc) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tc.function.arguments) as Record<string, unknown>;
      } catch {
        // Ignored parsing failures
      }

      let result: unknown;
      try {
        result = await executeTool(tc.function.name, args, patientId, userId);
      } catch (e) {
        result = { error: e instanceof Error ? e.message : String(e) };
      }

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result),
      });
    }),
  );
}

export type FallbackHistoryMessage = {
  role?: string;
  parts?: Array<{ text?: string }>;
  content?: string;
};

const MAX_TOOL_TURNS = 6;

/** Gemini chat history as OpenAI-style messages, system prompt first. */
export function buildFallbackMessages(
  history: FallbackHistoryMessage[],
  userMessage: string,
): OpenAiMessage[] {
  return [
    { role: 'system', content: GEMINI_SYSTEM_PROMPT },
    ...history.map((msg) => ({
      role: msg.role === 'model' ? 'assistant' : 'user',
      content: msg.parts?.[0]?.text ?? msg.content ?? '',
    })),
    { role: 'user', content: userMessage },
  ];
}

/** Ask the model repeatedly, running the tools it requests, until it answers. */
export async function runFallbackConversation(options: {
  messages: OpenAiMessage[];
  ask: () => Promise<{ text: string; toolCalls?: OpenAiToolCall[] }>;
  subscriber: Subscriber<unknown>;
  executeTool?: ToolExecutorFn;
  patientId?: string;
  userId?: string;
}): Promise<void> {
  const { messages, ask, subscriber, executeTool, patientId, userId } = options;

  for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
    const { text, toolCalls } = await ask();

    if (!toolCalls?.length || !executeTool) {
      subscriber.next({
        data: {
          text: text || translate(currentLocale(), 'assistant.cannotAnswer'),
        },
      });
      subscriber.complete();
      return;
    }

    messages.push({ role: 'assistant', content: null, tool_calls: toolCalls });
    await handleToolCalls(
      toolCalls,
      executeTool,
      patientId ?? '',
      userId,
      messages,
    );
  }

  subscriber.next({
    data: {
      text: translate(currentLocale(), 'assistant.cannotAnswer'),
    },
  });
  subscriber.complete();
}
