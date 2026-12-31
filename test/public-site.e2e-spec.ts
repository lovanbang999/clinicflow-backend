import * as request from 'supertest';
import { type Clinic, openClinic } from './clinic';

const RUN = `p9${Date.now()}`;

interface Reply {
  kind: string;
  text: string;
  times: { doctorId: string; date: string; startTime: string }[];
}
interface Chat {
  sessionId: string;
  reply: Reply;
}
interface Practitioner {
  fullName: string;
  roles: string[];
  licenseNumber: string;
  workingHours: { dayOfWeek: string }[];
}

describe('Public site and assistant (e2e)', () => {
  let clinic: Clinic;
  let call: Clinic['call'];
  /** What the provider says next, and everything that was sent to it. */
  const answers: object[] = [];
  const sent: string[] = [];

  const visit = async <T>(path: string) => {
    const res = await request(clinic.app.getHttpServer()).get(path).expect(200);
    return (res.body as { data: T }).data;
  };
  const ask = (message: string, more: object = { hasReadNotice: true }) =>
    call<Chat>('PATIENT', 'post', '/ai/chat', { message, ...more });

  beforeAll(async () => {
    clinic = await openClinic(RUN);
    call = clinic.call;
    // Nothing leaves this computer
    jest.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      sent.push(init?.body as string);
      const message = answers.shift();
      return Promise.resolve(
        message
          ? new Response(JSON.stringify({ choices: [{ message }] }))
          : new Response('', { status: 503 }),
      );
    });
  }, 60_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    await clinic.close();
  });

  it('shows the clinic to anybody, without its tax number', async () => {
    const shown = await visit<Record<string, unknown>>('/public/clinic');
    expect(shown).toMatchObject({
      phone: '028 0000 0000',
      openTime: '07:30',
      closeTime: '17:00',
      hasAssistant: true,
    });
    expect(shown.openDays).toHaveLength(7);
    expect(shown).not.toHaveProperty('taxId');
  });

  it('lists who practises here, and nothing private about them', async () => {
    const people = await visit<Practitioner[]>('/public/practitioners');
    expect(people.length).toBeGreaterThan(5);
    for (const person of people) {
      expect(person.licenseNumber).toBeTruthy();
      expect(person.roles).not.toContain('OWNER');
      expect(person).not.toHaveProperty('email');
      expect(person).not.toHaveProperty('phone');
    }
    expect(people.some((one) => one.workingHours.length > 0)).toBe(true);
  });

  it('offers every doctor with a first free time to visitors', async () => {
    const { doctors, serviceIds } = await visit<{
      doctors: {
        id: string;
        fee: number;
        days: { date: string; isOpen: boolean }[];
        nextFree: { date: string; startTime: string } | null;
      }[];
      serviceIds: string[];
    }>('/public/booking-options');
    const doctor = doctors.find(({ id }) => id === clinic.users.DOCTOR);
    expect(doctor?.days).toHaveLength(14);
    expect(doctor?.nextFree?.startTime).toMatch(/^\d\d:\d\d$/);
    expect(serviceIds.length).toBeGreaterThan(0);
    expect(doctor).not.toHaveProperty('email');
  });

  it('needs the notice before the first message', async () => {
    expect(await ask('Mấy giờ mở cửa?', {})).toBe('AI.NOTICE_NEEDED');
  });

  it('offers real free times, and goes on with the conversation', async () => {
    const doctorId = clinic.users.DOCTOR;
    answers.push(
      {
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: {
              name: 'findFreeTimes',
              arguments: JSON.stringify({ doctorId }),
            },
          },
        ],
      },
      { content: 'Bạn chọn một giờ bên dưới.' },
      { content: 'Khám 200.000 đ.' },
    );
    const { sessionId, reply } = await ask('Bác sĩ còn giờ nào?');
    expect(reply.kind).toBe('ANSWER');
    expect(reply.times.length).toBeGreaterThan(0);
    expect(reply.times[0].doctorId).toBe(doctorId);

    await ask('Giá bao nhiêu?', { sessionId });
    expect(sent.at(-1)).toContain('Bác sĩ còn giờ nào?');

    const kept = await call<{ messages: (Reply & { content: string })[] }>(
      'PATIENT',
      'get',
      `/ai/sessions/${sessionId}`,
    );
    expect(kept.messages).toHaveLength(4);
    expect(kept.messages[1].times).toEqual(reply.times);
  });

  it('keeps health questions here, also as history', async () => {
    const before = sent.length;
    const { sessionId, reply } = await ask('Tôi bị đau ngực');
    expect(reply.kind).toBe('DANGER');
    expect(reply.text).toContain('115');
    expect(sent).toHaveLength(before);

    answers.push({ content: 'Từ 07:30.' });
    await ask('Mấy giờ mở cửa?', { sessionId });
    expect(sent.at(-1)).not.toContain('đau ngực');
  });

  it('says so when no provider answers', async () => {
    expect((await ask('Xin chào')).reply.kind).toBe('UNAVAILABLE');
  });

  it('deletes a conversation for good', async () => {
    const [{ id }] = await call<{ id: string }[]>(
      'PATIENT',
      'get',
      '/ai/sessions',
    );
    await call('PATIENT', 'delete', `/ai/sessions/${id}`);
    expect(await call('PATIENT', 'get', `/ai/sessions/${id}`)).toBe(
      'AI.SESSION.NOT_FOUND',
    );
    expect(
      await clinic.prisma.aiChatMessage.count({ where: { sessionId: id } }),
    ).toBe(0);
  });

  it('can be switched off by the owner', async () => {
    const flow = '/admin/settings/flow';
    await call('OWNER', 'patch', flow, { assistant: false });
    try {
      expect(await ask('Xin chào')).toBe('AI.ASSISTANT.OFF');
      expect(await visit('/public/clinic')).toMatchObject({
        hasAssistant: false,
      });
    } finally {
      await call('OWNER', 'patch', flow, { assistant: true });
    }
  });
});
