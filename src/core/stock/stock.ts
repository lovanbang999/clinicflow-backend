import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { getClinicTodayUtc } from 'src/common/utils/date.util';

type Tx = Prisma.TransactionClient;

export interface Batch {
  id: string;
  quantity: number;
  expiry: Date | null;
}

/**
 * First expiry, first out. A batch without a date is stock from before batches:
 * it goes first, so nothing undated stays on the shelf. Null: not enough.
 */
export function pickBatches(
  batches: Batch[],
  quantity: number,
): { batchId: string; quantity: number }[] | null {
  const byExpiry = [...batches].sort(
    (a, b) => (a.expiry?.getTime() ?? 0) - (b.expiry?.getTime() ?? 0),
  );
  const picks: { batchId: string; quantity: number }[] = [];
  let missing = quantity;
  for (const batch of byExpiry) {
    if (missing === 0) break;
    const taken = Math.min(batch.quantity, missing);
    if (taken === 0) continue;
    picks.push({ batchId: batch.id, quantity: taken });
    missing -= taken;
  }
  return missing === 0 ? picks : null;
}

/** Batches that may be handed out today: not recalled, not past their date. */
export const usableBatches = () =>
  ({
    quantity: { gt: 0 },
    heldAt: null,
    OR: [{ expiry: null }, { expiry: { gte: getClinicTodayUtc() } }],
  }) satisfies Prisma.MedicineBatchWhereInput;

/** Takes one line of a prescription off the shelf. */
export async function takeFromStock(
  tx: Tx,
  line: {
    medicineId: string;
    medicineName: string;
    quantity: number;
    prescriptionItemId: string;
    visitId: string;
  },
  actorId: string,
): Promise<void> {
  const { medicineId, medicineName, quantity } = line;
  // Two pharmacists at the same shelf: the second waits, then counts again
  await tx.$queryRaw`SELECT id FROM medicines WHERE id = ${medicineId} FOR NO KEY UPDATE`;
  const batches = await tx.medicineBatch.findMany({
    where: { medicineId, ...usableBatches() },
    select: { id: true, quantity: true, expiry: true },
  });
  const picks = pickBatches(batches, quantity);
  if (!picks) {
    throw new ApiException(
      'MEDICINE.OUT_OF_STOCK',
      `Not enough ${medicineName} in stock`,
      HttpStatus.CONFLICT,
      'The medicine cannot be handed out',
      { medicine: medicineName },
    );
  }
  for (const pick of picks) {
    await tx.medicineBatch.update({
      where: { id: pick.batchId },
      data: { quantity: { decrement: pick.quantity } },
    });
    await tx.stockMovement.create({
      data: {
        batchId: pick.batchId,
        kind: 'DISPENSED',
        quantity: -pick.quantity,
        prescriptionItemId: line.prescriptionItemId,
        visitId: line.visitId,
        byId: actorId,
      },
    });
  }
}
