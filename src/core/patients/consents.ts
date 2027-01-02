import { ConsentPurpose, Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/** Which column of the profile says what counts now. */
export interface ConsentState {
  dataNoticeAt: Date | null;
  allowsReminders: boolean;
  allowsStatistics: boolean;
}

const given = (state: ConsentState): Record<ConsentPurpose, boolean> => ({
  DATA_NOTICE: state.dataNoticeAt !== null,
  REMINDERS: state.allowsReminders,
  STATISTICS: state.allowsStatistics,
});

/** Adds a line for every answer that is not what it was. */
export async function logConsents(
  tx: Tx,
  patientProfileId: string,
  before: ConsentState,
  after: ConsentState,
  byId: string,
): Promise<void> {
  const [was, is] = [given(before), given(after)];
  const changed = Object.values(ConsentPurpose).filter((p) => was[p] !== is[p]);
  if (changed.length === 0) return;
  await tx.consent.createMany({
    data: changed.map((purpose) => ({
      patientProfileId,
      purpose,
      given: is[purpose],
      byId,
    })),
  });
}

export const NO_CONSENT: ConsentState = {
  dataNoticeAt: null,
  allowsReminders: false,
  allowsStatistics: false,
};
