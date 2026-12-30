import { Prisma } from '@prisma/client';

/**
 * Row locks. PostgreSQL runs at READ COMMITTED: each statement sees what others
 * have committed so far. So lock the row first, then read and count; the
 * numbers cannot change until this transaction ends.
 *
 * NO KEY UPDATE, not UPDATE: inserting a row that points at the locked one (a
 * booking for this doctor) must not have to wait.
 *
 * When one transaction needs several locks, take them in the order below.
 */

/** Serialises everything that takes a place with this doctor. */
export const lockDoctor = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR NO KEY UPDATE`;

/** Serialises payments and item changes of one invoice. */
export const lockInvoice = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR NO KEY UPDATE`;

/** Serialises the "is every test done?" check of one visit. */
export const lockMedicalRecord = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT id FROM medical_records WHERE id = ${id} FOR NO KEY UPDATE`;

/** Serialises everything that happens to one visit. Taken after lockDoctor. */
export const lockVisit = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT id FROM visits WHERE id = ${id} FOR NO KEY UPDATE`;
