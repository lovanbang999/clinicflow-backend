-- Phase 7: what the screens of the owner and the clinical lead need. All or nothing.
BEGIN;

-- CreateEnum
CREATE TYPE "MedicineKind" AS ENUM ('DRUG', 'SUPPLEMENT');

-- CreateEnum
CREATE TYPE "DiseaseCertainty" AS ENUM ('SUSPECTED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "PricedKind" AS ENUM ('SERVICE', 'MEDICINE', 'CONSULTATION');

-- CreateEnum
CREATE TYPE "DataRequestKind" AS ENUM ('ACCESS', 'COPY', 'CORRECT', 'DELETE', 'RESTRICT', 'WITHDRAW_CONSENT');

-- CreateEnum
CREATE TYPE "DataRequestStatus" AS ENUM ('OPEN', 'DONE', 'REFUSED');

-- AlterTable
ALTER TABLE "disease_reports" ADD COLUMN     "caseCode" TEXT,
ADD COLUMN     "caseCodeAt" TIMESTAMP(3),
ADD COLUMN     "caseCodeById" TEXT,
ADD COLUMN     "certainty" "DiseaseCertainty",
ADD COLUMN     "correctedAt" TIMESTAMP(3),
ADD COLUMN     "correctedById" TEXT,
ADD COLUMN     "correction" TEXT,
ADD COLUMN     "exposure" TEXT,
ADD COLUMN     "onsetOn" DATE,
ADD COLUMN     "receivedBy" TEXT,
ADD COLUMN     "remindedAt" TIMESTAMP(3),
ADD COLUMN     "withdrawnById" TEXT,
ADD COLUMN     "withdrawnReason" TEXT;

-- AlterTable
ALTER TABLE "incidents" ADD COLUMN     "calledAt" TIMESTAMP(3),
ADD COLUMN     "calledById" TEXT,
ADD COLUMN     "calledTo" TEXT,
ADD COLUMN     "cause" TEXT,
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "dueOn" DATE,
ADD COLUMN     "prevention" TEXT,
ADD COLUMN     "reportedLevel" TEXT,
ADD COLUMN     "responsibleId" TEXT,
ADD COLUMN     "seenAt" TIMESTAMP(3),
ADD COLUMN     "sentOn" DATE,
ADD COLUMN     "sentTo" TEXT;

-- AlterTable
ALTER TABLE "medicines" ADD COLUMN     "kind" "MedicineKind" NOT NULL DEFAULT 'DRUG';

-- AlterTable
ALTER TABLE "notifiable_diseases" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "service_parameters" ADD COLUMN     "criticalSignedAt" TIMESTAMP(3),
ADD COLUMN     "criticalSignedById" TEXT;

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "bookableOnline" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sign_offs" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "signedById" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sign_offs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_changes" (
    "id" TEXT NOT NULL,
    "kind" "PricedKind" NOT NULL,
    "refId" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "previousPrice" DECIMAL(12,2),
    "effectiveFrom" DATE NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_marks" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "reviewedById" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "kind" "DataRequestKind" NOT NULL,
    "detail" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueOn" DATE NOT NULL,
    "status" "DataRequestStatus" NOT NULL DEFAULT 'OPEN',
    "result" TEXT,
    "createdById" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_marks" (
    "key" TEXT NOT NULL,
    "doneById" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duty_marks_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "sign_offs_subject_signedAt_idx" ON "sign_offs"("subject", "signedAt" DESC);

-- CreateIndex
CREATE INDEX "price_changes_kind_refId_effectiveFrom_idx" ON "price_changes"("kind", "refId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "price_changes_appliedAt_effectiveFrom_idx" ON "price_changes"("appliedAt", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "review_marks_key_key" ON "review_marks"("key");

-- CreateIndex
CREATE UNIQUE INDEX "data_requests_number_key" ON "data_requests"("number");

-- CreateIndex
CREATE INDEX "data_requests_status_dueOn_idx" ON "data_requests"("status", "dueOn");

-- CreateIndex
CREATE INDEX "data_requests_patientProfileId_idx" ON "data_requests"("patientProfileId");

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Rules the database keeps ────────────────────────────────────────────

-- One price per thing and day. A cancelled one makes room for another
CREATE UNIQUE INDEX "price_changes_one_per_day" ON "price_changes"("kind", "refId", "effectiveFrom")
  WHERE "cancelledAt" IS NULL AND "appliedAt" IS NULL;

ALTER TABLE "price_changes" ADD CONSTRAINT "price_changes_price_check" CHECK ("price" > 0);

-- What was signed stays as it was signed
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON sign_offs
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();

-- A supplement cannot get on a prescription, whichever way it is written
CREATE FUNCTION refuse_supplement_on_prescription() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM medicines WHERE id = NEW."medicineId" AND kind = 'SUPPLEMENT') THEN
    RAISE EXCEPTION 'A dietary supplement cannot be prescribed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER no_supplement BEFORE INSERT OR UPDATE OF "medicineId" ON prescription_items
  FOR EACH ROW EXECUTE FUNCTION refuse_supplement_on_prescription();

-- ── Existing data ───────────────────────────────────────────────────────

-- Until now patients could ask for everything except X-rays
UPDATE services SET "bookableOnline" = true WHERE NOT radiation AND NOT "isProcedure";

-- The number of a supplement says what it is
UPDATE medicines SET kind = 'SUPPLEMENT' WHERE registration_number ~* '(ĐKSP|XNCB|ĐKCB)';

COMMIT;
