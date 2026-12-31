-- FIX-08: messages by Zalo or SMS. FIX-09: signed files of additions.
-- The new values are used in the next migration: not possible in the same one.

-- AlterEnum
ALTER TYPE "JobKind" ADD VALUE 'SIGN_ADDENDUM';

-- AlterEnum
ALTER TYPE "SignedDocumentKind" ADD VALUE 'ADDENDUM';

-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('SMS', 'ZALO');

-- AlterTable: nobody gets a message by Zalo without having chosen it
ALTER TABLE "patient_profiles" ADD COLUMN     "messageChannel" "MessageChannel" NOT NULL DEFAULT 'SMS';

-- AlterTable
ALTER TABLE "simulated_messages" ADD COLUMN     "channel" "MessageChannel" NOT NULL DEFAULT 'SMS';
