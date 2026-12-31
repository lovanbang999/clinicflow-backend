-- Phase 10: connections to other systems. All or nothing.
BEGIN;

-- CreateEnum
CREATE TYPE "JobKind" AS ENUM ('SIGN_RECORD', 'SIGN_PRESCRIPTION', 'SEND_PRESCRIPTION', 'SEND_INVOICE', 'SEND_MESSAGE');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('WAITING', 'DONE', 'REFUSED');

-- CreateEnum
CREATE TYPE "SignedDocumentKind" AS ENUM ('RECORD', 'PRESCRIPTION');

-- CreateEnum
CREATE TYPE "QrPaymentStatus" AS ENUM ('WAITING', 'PAID', 'CANCELLED', 'NEEDS_CHECK', 'SETTLED');

-- AlterTable
ALTER TABLE "tax_invoices" ADD COLUMN     "authorityCode" TEXT,
ADD COLUMN     "issuedAt" TIMESTAMP(3),
ADD COLUMN     "lookupCode" TEXT,
ADD COLUMN     "officialNumber" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "prescriberCode" TEXT;

-- CreateTable
CREATE TABLE "connection_jobs" (
    "id" TEXT NOT NULL,
    "kind" "JobKind" NOT NULL,
    "refId" TEXT NOT NULL,
    "visitId" TEXT,
    "label" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'WAITING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "problem" TEXT,
    "answer" TEXT,
    "payload" JSONB,
    "externalRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "connection_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signed_documents" (
    "id" TEXT NOT NULL,
    "kind" "SignedDocumentKind" NOT NULL,
    "refId" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "signerId" TEXT NOT NULL,
    "signerName" TEXT NOT NULL,
    "certificate" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signed_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_payments" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "chargeIds" TEXT[],
    "amount" INTEGER NOT NULL,
    "status" "QrPaymentStatus" NOT NULL DEFAULT 'WAITING',
    "qrText" TEXT NOT NULL,
    "providerRef" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "bankRef" TEXT,
    "receivedAmount" INTEGER,
    "receivedAt" TIMESTAMP(3),
    "receiptId" TEXT,
    "problem" TEXT,
    "settledNote" TEXT,
    "settledById" TEXT,
    "settledAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "connection_jobs_status_nextTryAt_idx" ON "connection_jobs"("status", "nextTryAt");

-- CreateIndex
CREATE INDEX "connection_jobs_visitId_idx" ON "connection_jobs"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "connection_jobs_kind_refId_key" ON "connection_jobs"("kind", "refId");

-- CreateIndex
CREATE INDEX "signed_documents_visitId_idx" ON "signed_documents"("visitId");

-- CreateIndex
CREATE INDEX "signed_documents_certificate_idx" ON "signed_documents"("certificate");

-- CreateIndex
CREATE UNIQUE INDEX "signed_documents_kind_refId_key" ON "signed_documents"("kind", "refId");

-- CreateIndex
CREATE UNIQUE INDEX "qr_payments_code_key" ON "qr_payments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "qr_payments_bankRef_key" ON "qr_payments"("bankRef");

-- CreateIndex
CREATE INDEX "qr_payments_visitId_idx" ON "qr_payments"("visitId");

-- CreateIndex
CREATE INDEX "qr_payments_status_idx" ON "qr_payments"("status");

-- A signed document is written once, like the record it shows
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON signed_documents
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();

-- Invoices made before there was anything to send them to
INSERT INTO connection_jobs ("id", "kind", "refId", "visitId", "label")
SELECT gen_random_uuid()::text, 'SEND_INVOICE', "id", "visitId", "number"
FROM tax_invoices WHERE "status" = 'WAITING';

COMMIT;
