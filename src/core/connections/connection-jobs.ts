import type { JobKind, Prisma } from '@prisma/client';

export interface NewJob {
  kind: JobKind;
  refId: string;
  visitId?: string | null;
  /** A code people know it by. Never a name: more roles read it than the record. */
  label: string;
  payload?: Prisma.InputJsonObject;
}

/**
 * Notes that another system has to hear about something. Call it in the
 * transaction of what happened: then neither is ever there without the other.
 * The clinic does not wait for the answer, see ConnectionWorker.
 */
export async function enqueueJobs(
  tx: Prisma.TransactionClient,
  ...jobs: NewJob[]
): Promise<void> {
  await tx.connectionJob.createMany({ data: jobs, skipDuplicates: true });
}

/** What screens show about a job. */
export const jobRow = {
  id: true,
  kind: true,
  refId: true,
  label: true,
  status: true,
  attempts: true,
  nextTryAt: true,
  problem: true,
  answer: true,
  createdAt: true,
  doneAt: true,
} as const satisfies Prisma.ConnectionJobSelect;
