import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { PrismaService } from '../database/prisma/prisma.service';

type Tx = Prisma.TransactionClient;

/** Everything that belongs to a patient. patient-merge.spec.ts compares it with the schema. */
export const PATIENT_TABLES = [
  'bookings',
  'visits',
  'medical_records',
  'prescriptions',
  'visit_service_orders',
  'lab_orders',
  'invoices',
  'patient_allergies',
  'patient_relatives',
  'emergency_accesses',
  'call_tasks',
  'service_requests',
  'incidents',
  'recall_calls',
  'data_requests',
  'family_links',
  'consents',
  'ai_chat_sessions',
] as const;

/** What the lead chooses, field by field, from the profile that goes. */
export const MERGE_FIELDS = [
  'fullName',
  'phone',
  'email',
  'dateOfBirth',
  'gender',
  'address',
  'nationalId',
  'occupation',
  'ethnicity',
  'nationality',
  'workplace',
  'bloodType',
  'familyHistory',
  'chronicConditions',
  'emergencyContactName',
  'emergencyContactPhone',
  'emergencyContactRelation',
] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];

export interface MergeInput {
  keptId: string;
  goneId: string;
  /** Fields to take from the profile that goes. The others stay. */
  take: MergeField[];
  reason: string;
}

/** Joins two profiles of one person, and can take them apart again. */
@Injectable()
export class PatientMerger {
  constructor(private readonly prisma: PrismaService) {}

  merge(input: MergeInput, actorId: string): Promise<{ id: string }> {
    const { keptId, goneId, take, reason } = input;
    return this.prisma.$transaction(
      async (tx) => {
        const [kept, gone] = await this.lockBoth(tx, keptId, goneId);
        if (kept.userId && gone.userId) {
          throw new ApiException(
            'PATIENT.TWO_ACCOUNTS',
            'Both profiles have an account to sign in with',
            HttpStatus.CONFLICT,
          );
        }
        const here = await tx.visit.count({
          where: { patientProfileId: goneId, status: 'OPEN' },
        });
        if (here > 0) {
          throw new ApiException(
            'PATIENT.HAS_OPEN_VISIT',
            'This patient is at the clinic now',
            HttpStatus.CONFLICT,
          );
        }

        const moved: Record<string, string[]> = {};
        for (const table of PATIENT_TABLES) {
          moved[table] = await this.moveRows(tx, table, goneId, keptId);
        }
        const before = Object.fromEntries(
          [
            ...MERGE_FIELDS,
            'userId',
            'allergyStatus' as const,
            'allergiesAskedAt' as const,
          ].map((field) => [field, kept[field as MergeField] ?? null]),
        );
        const changes: Record<string, unknown> = Object.fromEntries(
          take.map((field) => [field, gone[field]]),
        );
        // An empty field loses nothing by being filled
        for (const field of MERGE_FIELDS) {
          if (kept[field] === null && gone[field] !== null) {
            changes[field] = gone[field];
          }
        }
        if (gone.userId) changes.userId = gone.userId;
        // Whoever was once allergic is still allergic
        if (
          gone.allergyStatus === 'KNOWN' ||
          kept.allergyStatus === 'UNKNOWN'
        ) {
          changes.allergyStatus = gone.allergyStatus;
          changes.allergiesAskedAt = gone.allergiesAskedAt;
        }
        await tx.patientProfile.update({
          where: { id: goneId },
          data: { mergedIntoId: keptId, userId: null },
        });
        await tx.patientProfile.update({
          where: { id: keptId },
          data: changes as Prisma.PatientProfileUncheckedUpdateInput,
        });
        return tx.patientMerge.create({
          data: {
            keptId,
            goneId,
            goneCode: gone.patientCode,
            reason,
            before: { ...before, goneUserId: gone.userId },
            moved,
            byId: actorId,
          },
          select: { id: true },
        });
      },
      { timeout: 30_000 },
    );
  }

  /** What came later stays with the profile that was in use. */
  undo(mergeId: string, actorId: string): Promise<{ goneId: string }> {
    return this.prisma.$transaction(
      async (tx) => {
        const merge = await tx.patientMerge.findUnique({
          where: { id: mergeId },
        });
        if (!merge || merge.undoneAt) {
          throw new ApiException(
            'PATIENT.MERGE_NOT_FOUND',
            'There is nothing to undo',
            HttpStatus.NOT_FOUND,
          );
        }
        const { keptId, goneId } = merge;
        await tx.$queryRaw`SELECT id FROM patient_profiles
          WHERE id IN (${keptId}, ${goneId}) ORDER BY id FOR NO KEY UPDATE`;
        const moved = merge.moved as Record<string, string[]>;
        for (const table of PATIENT_TABLES) {
          const ids = moved[table] ?? [];
          if (ids.length === 0) continue;
          await tx.$executeRaw`UPDATE ${Prisma.raw(`"${table}"`)}
            SET "patientProfileId" = ${goneId}
            WHERE id IN (${Prisma.join(ids)}) AND "patientProfileId" = ${keptId}`;
        }
        const { goneUserId, ...before } = merge.before as Record<
          string,
          string | null
        >;
        await tx.patientProfile.update({
          where: { id: keptId },
          data: before as Prisma.PatientProfileUncheckedUpdateInput,
        });
        await tx.patientProfile.update({
          where: { id: goneId },
          data: { mergedIntoId: null, userId: goneUserId },
        });
        await tx.patientMerge.update({
          where: { id: mergeId },
          data: { undoneAt: new Date(), undoneById: actorId },
        });
        return { goneId };
      },
      { timeout: 30_000 },
    );
  }

  private async lockBoth(tx: Tx, keptId: string, goneId: string) {
    await tx.$queryRaw`SELECT id FROM patient_profiles
      WHERE id IN (${keptId}, ${goneId}) ORDER BY id FOR NO KEY UPDATE`;
    const profiles = await tx.patientProfile.findMany({
      where: { id: { in: [keptId, goneId] }, mergedIntoId: null },
    });
    const kept = profiles.find((p) => p.id === keptId);
    const gone = profiles.find((p) => p.id === goneId);
    if (!kept || !gone || keptId === goneId) {
      throw new ApiException(
        'PATIENT.CANNOT_MERGE',
        'Choose two profiles that are both in use',
        HttpStatus.CONFLICT,
      );
    }
    return [kept, gone] as const;
  }

  private async moveRows(
    tx: Tx,
    table: (typeof PATIENT_TABLES)[number],
    from: string,
    to: string,
  ): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE ${Prisma.raw(`"${table}"`)} SET "patientProfileId" = ${to}
      WHERE "patientProfileId" = ${from} RETURNING id`;
    return rows.map((r) => r.id);
  }
}
