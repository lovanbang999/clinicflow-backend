import {
  NotReadyError,
  RefusedError,
  UnreachableError,
} from 'src/core/connections/connection-errors';
import { ConnectionWorker, waitAfter } from './connection-worker';

const MINUTE = 60_000;

describe('ConnectionWorker', () => {
  it('waits longer each time, and never stops', () => {
    const minutes = [1, 2, 3, 4, 5, 6, 7, 500].map(
      (n) => waitAfter(n) / MINUTE,
    );
    expect(minutes).toEqual([1, 5, 15, 60, 240, 720, 720, 720]);
  });

  const handler = { isConnected: true, handle: jest.fn() };
  const off = { isConnected: false, handle: jest.fn() };
  const job = {
    id: 'job',
    kind: 'SEND_INVOICE',
    label: 'HD-1',
    attempts: 1,
    status: 'WAITING',
  };
  const jobs = {
    findMany: jest.fn().mockResolvedValue([{ id: 'job', attempts: 0 }]),
    updateManyAndReturn: jest.fn().mockResolvedValue([job]),
    updateMany: jest.fn(),
  };
  const worker = new ConnectionWorker(
    { connectionJob: jobs } as never,
    off as never,
    off as never,
    handler as never,
    off as never,
  );
  const resultOf = async (error: unknown) => {
    jobs.updateMany.mockClear();
    handler.handle.mockRejectedValueOnce(error);
    await worker.run();
    const [[{ data }]] = jobs.updateMany.mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    return data;
  };

  it('leaves alone what has no provider', async () => {
    handler.handle.mockResolvedValueOnce({});
    await worker.run();
    expect(jobs.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kind: { in: ['SEND_INVOICE'] },
        }) as unknown,
      }),
    );
  });

  it('stops only after a clear no', async () => {
    expect(await resultOf(new RefusedError('REFUSED', 'Wrong code'))).toEqual({
      status: 'REFUSED',
      problem: 'REFUSED',
      answer: 'Wrong code',
    });
    for (const [error, problem] of [
      [new UnreachableError('500'), 'NO_ANSWER'],
      [new NotReadyError('ORIGINAL_FIRST'), 'ORIGINAL_FIRST'],
      [new Error('A mistake of ours'), 'FAILED'],
    ] as const) {
      const data = await resultOf(error);
      expect(data).toMatchObject({ problem });
      expect(data.status).toBeUndefined();
    }
  });

  it('does not send what another backend has taken', async () => {
    handler.handle.mockClear();
    jobs.updateManyAndReturn.mockResolvedValueOnce([]);
    expect(await worker.run()).toBe(0);
    expect(handler.handle).not.toHaveBeenCalled();
  });
});
