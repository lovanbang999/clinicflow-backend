import type { ConfigService } from '@nestjs/config';
import { runWithLocale } from 'src/common/i18n/locale';
import type { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import type { AiSessionService } from './ai-session.service';
import { AssistantProviders } from './assistant-providers';
import type { AssistantTools } from './assistant-tools.service';
import { AssistantService } from './assistant.service';

const SESSION = 'session-1';
const TIME = {
  doctorId: 'd1',
  doctorName: 'Lê Thị Bình',
  date: '2027-01-04',
  startTime: '08:00',
};

interface Sent {
  model: string;
  messages: { role: string; content: string; tool_calls?: unknown }[];
}

function setUp({
  keys = { GEMINI_API_KEY: 'k1', GROQ_API_KEY: 'k2' } as Record<string, string>,
  isSwitchedOn = true,
} = {}) {
  const answers: (object | number)[] = [];
  const sent: Sent[] = [];
  const fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, init) => {
      sent.push(JSON.parse(init?.body as string) as Sent);
      const next = answers.shift() ?? 500;
      return Promise.resolve(
        typeof next === 'number'
          ? new Response('', { status: next })
          : new Response(JSON.stringify({ choices: [{ message: next }] })),
      );
    });
  const sessions = {
    create: jest.fn().mockResolvedValue(SESSION),
    assertOwn: jest.fn().mockResolvedValue(undefined),
    history: jest.fn().mockResolvedValue([]),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const tools = {
    run: jest.fn().mockResolvedValue({ result: { ok: true }, times: [TIME] }),
  };
  const service = new AssistantService(
    new AssistantProviders({
      get: (name: string) => keys[name],
    } as unknown as ConfigService),
    tools as unknown as AssistantTools,
    sessions as unknown as AiSessionService,
    {
      getFlowSettings: () => Promise.resolve({ assistant: isSwitchedOn }),
      getPublicClinic: () =>
        Promise.resolve({ name: 'Seedwell', address: 'Số 1 đường Mẫu' }),
    } as unknown as AdminSettingsService,
  );
  const ask = (message: string, sessionId?: string) =>
    service.chat('u1', message, { sessionId, hasReadNotice: true });
  return { service, ask, answers, sent, sessions, tools, fetchMock };
}

const call = (name: string, args: object) => ({
  content: null,
  tool_calls: [
    {
      id: 'c1',
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
      extra_content: { google: { thought_signature: 'abc' } },
    },
  ],
});

describe('AssistantService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('answers and keeps the conversation', async () => {
    const { ask, answers, sent, sessions } = setUp();
    answers.push({ content: 'From 07:30.' });

    const { sessionId, reply } = await ask('When do you open?');

    expect(sessionId).toBe(SESSION);
    expect(reply).toEqual({ kind: 'ANSWER', text: 'From 07:30.', times: [] });
    expect(sessions.save).toHaveBeenCalledWith(
      SESSION,
      'When do you open?',
      reply,
    );
    expect(sent[0].messages[0].content).toContain('Số 1 đường Mẫu');
  });

  it('asks for the language of the screen', async () => {
    const { ask, answers, sent } = setUp();
    answers.push({ content: 'a' }, { content: 'b' });

    await runWithLocale('en', () => ask('Hi'));
    await runWithLocale('vi', () => ask('Hi'));

    expect(sent[0].messages[0].content).toContain('Write in English');
    expect(sent[1].messages[0].content).toContain('Write in Vietnamese');
  });

  it.each([
    ['Tôi bị đau ngực', 'DANGER', '115'],
    ['Tôi bị sốt', 'HEALTH', 'gọi phòng khám'],
  ])('%s never leaves the server', async (message, kind, text) => {
    const { ask, fetchMock, sessions } = setUp();

    const { reply } = await ask(message);

    expect(reply.kind).toBe(kind);
    expect(reply.text).toContain(text);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessions.save).toHaveBeenCalled();
  });

  it('replaces what the model recognised as a health question', async () => {
    const { ask, answers } = setUp();
    answers.push({ content: '[[HEALTH]]' }, { content: ' [[DANGER]] ' });

    expect((await ask('Which specialty for my knee?')).reply.kind).toBe(
      'HEALTH',
    );
    expect((await ask('He is not waking up')).reply.kind).toBe('DANGER');
  });

  it('runs tools, hands signed calls back unchanged, and offers times', async () => {
    const { ask, answers, sent, tools } = setUp();
    answers.push(call('findFreeTimes', { doctorId: 'd1' }), {
      content: 'Pick one.',
    });

    const { reply } = await ask('Free on Monday?');

    expect(tools.run).toHaveBeenCalledWith('findFreeTimes', { doctorId: 'd1' });
    expect(reply.times).toEqual([TIME]);
    expect(sent[1].messages.at(-2)?.tool_calls).toEqual(
      call('findFreeTimes', { doctorId: 'd1' }).tool_calls,
    );
    expect(sent[1].messages.at(-1)).toMatchObject({
      role: 'tool',
      content: '{"ok":true}',
    });
  });

  it('goes to the next provider, with the same question', async () => {
    const { ask, answers, sent } = setUp();
    answers.push(429, { content: 'Hello' });

    expect((await ask('Hi')).reply.text).toBe('Hello');
    expect(sent.map(({ model }) => model)).toEqual([
      'gemini-3.8-flash',
      'openai/gpt-oss-120b',
    ]);
    expect(sent[1].messages).toHaveLength(2);
  });

  it('says so when nobody answers', async () => {
    const { ask } = setUp();
    expect((await ask('Hi')).reply.kind).toBe('UNAVAILABLE');
  });

  it('stops a model that only ever calls tools', async () => {
    const { ask, answers, fetchMock } = setUp({
      keys: { GEMINI_API_KEY: 'k' },
    });
    answers.push(...Array.from({ length: 9 }, () => call('listPrices', {})));

    expect((await ask('Prices?')).reply.kind).toBe('UNAVAILABLE');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('needs the notice to begin, not to go on', async () => {
    const { service, answers, sessions } = setUp();
    await expect(service.chat('u1', 'Hi', {})).rejects.toMatchObject({
      response: { messageCode: 'AI.NOTICE_NEEDED' },
    });

    answers.push({ content: 'Hello' });
    await service.chat('u1', 'Hi', { sessionId: SESSION });
    expect(sessions.assertOwn).toHaveBeenCalledWith(SESSION, 'u1');
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it.each<Parameters<typeof setUp>[0]>([
    { isSwitchedOn: false },
    { keys: {} },
    { keys: { GEMINI_API_KEY: 'your_gemini_api_key' } },
  ])('is off with %j', async (options) => {
    const { service, ask, fetchMock } = setUp(options);
    expect(await service.isOn()).toBe(false);
    await expect(ask('Hi')).rejects.toMatchObject({
      response: { messageCode: 'AI.ASSISTANT.OFF' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
