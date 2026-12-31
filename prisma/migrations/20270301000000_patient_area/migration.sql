-- Phase 8: the patient area. All or nothing.
BEGIN;

-- CreateEnum
CREATE TYPE "FamilyLinkStatus" AS ENUM ('WAITING', 'VERIFIED', 'REFUSED');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('DATA_NOTICE', 'REMINDERS', 'STATISTICS');

-- AlterTable
ALTER TABLE "patient_profiles" ADD COLUMN     "phoneCheckedAt" TIMESTAMP(3),
ADD COLUMN     "phoneCheckedById" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "loginPhone" TEXT,
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "password" DROP NOT NULL;

-- CreateTable
CREATE TABLE "family_links" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "status" "FamilyLinkStatus" NOT NULL DEFAULT 'WAITING',
    "note" TEXT,
    "agreedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consents" (
    "id" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "given" BOOLEAN NOT NULL,
    "byId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phone_codes" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "ticketHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "simulated_messages" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "simulated_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_reads" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "display_screens" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "codeHash" TEXT,
    "codeExpiresAt" TIMESTAMP(3),
    "keyHash" TEXT,
    "openedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "display_screens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "family_links_userId_idx" ON "family_links"("userId");

-- CreateIndex
CREATE INDEX "family_links_patientProfileId_idx" ON "family_links"("patientProfileId");

-- CreateIndex
CREATE INDEX "family_links_status_idx" ON "family_links"("status");

-- CreateIndex
CREATE INDEX "consents_patientProfileId_createdAt_idx" ON "consents"("patientProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "phone_codes_ticketHash_key" ON "phone_codes"("ticketHash");

-- CreateIndex
CREATE INDEX "phone_codes_phone_createdAt_idx" ON "phone_codes"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "phone_codes_ipAddress_createdAt_idx" ON "phone_codes"("ipAddress", "createdAt");

-- CreateIndex
CREATE INDEX "simulated_messages_createdAt_idx" ON "simulated_messages"("createdAt");

-- CreateIndex
CREATE INDEX "visit_reads_visitId_idx" ON "visit_reads"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "visit_reads_userId_visitId_key" ON "visit_reads"("userId", "visitId");

-- CreateIndex
CREATE UNIQUE INDEX "display_screens_name_key" ON "display_screens"("name");

-- CreateIndex
CREATE UNIQUE INDEX "display_screens_codeHash_key" ON "display_screens"("codeHash");

-- CreateIndex
CREATE UNIQUE INDEX "display_screens_keyHash_key" ON "display_screens"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "users_loginPhone_key" ON "users"("loginPhone");

-- AddForeignKey
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_reads" ADD CONSTRAINT "visit_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_reads" ADD CONSTRAINT "visit_reads_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Everybody can sign in with something: a phone, or an address with a password
ALTER TABLE "users" ADD CONSTRAINT "users_can_sign_in"
  CHECK ("loginPhone" IS NOT NULL OR ("email" IS NOT NULL AND "password" IS NOT NULL));

-- What patients agreed to before the list existed. When exactly is not known.
INSERT INTO "consents" ("id", "patientProfileId", "purpose", "given", "createdAt")
SELECT gen_random_uuid()::text, "id", 'DATA_NOTICE'::"ConsentPurpose", true, "dataNoticeAt" FROM "patient_profiles" WHERE "dataNoticeAt" IS NOT NULL
UNION ALL
SELECT gen_random_uuid()::text, "id", 'REMINDERS', true, COALESCE("dataNoticeAt", "updatedAt") FROM "patient_profiles" WHERE "allowsReminders"
UNION ALL
SELECT gen_random_uuid()::text, "id", 'STATISTICS', true, COALESCE("dataNoticeAt", "updatedAt") FROM "patient_profiles" WHERE "allowsStatistics";

COMMIT;
