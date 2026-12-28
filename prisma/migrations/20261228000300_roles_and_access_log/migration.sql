-- ── Staff roles ─────────────────────────────────────────────────────────
-- users.role held one value. Now an account is a patient or a staff account,
-- and a staff account holds any number of roles in staff_role_assignments.

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('PATIENT', 'STAFF');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('RECEPTIONIST', 'CASHIER', 'NURSE', 'DOCTOR', 'TECHNICIAN', 'PHARMACIST', 'CLINICAL_LEAD', 'OWNER');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "accountType" "AccountType" NOT NULL DEFAULT 'PATIENT',
ADD COLUMN     "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "licenseIssuedAt" DATE,
ADD COLUMN     "licenseNumber" TEXT,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "roles" "StaffRole"[] DEFAULT ARRAY[]::"StaffRole"[],
ADD COLUMN     "username" TEXT;

-- CreateTable
CREATE TABLE "staff_role_assignments" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "grantedBy" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_role_assignments_role_idx" ON "staff_role_assignments"("role");

-- CreateIndex
CREATE UNIQUE INDEX "staff_role_assignments_userId_role_key" ON "staff_role_assignments"("userId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_accountType_idx" ON "users"("accountType");

-- CreateIndex
CREATE INDEX "users_roles_idx" ON "users" USING GIN ("roles");

-- AddForeignKey
ALTER TABLE "staff_role_assignments" ADD CONSTRAINT "staff_role_assignments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_role_assignments" ADD CONSTRAINT "staff_role_assignments_grantedBy_fkey" FOREIGN KEY ("grantedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- users.roles repeats the assignments so that a query for "every doctor" needs
-- no join. This trigger is the only writer, so the two can never disagree.
CREATE FUNCTION sync_user_roles() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    CASE WHEN TG_OP <> 'INSERT' THEN OLD."userId" END,
    CASE WHEN TG_OP <> 'DELETE' THEN NEW."userId" END]
  LOOP
    CONTINUE WHEN target IS NULL;
    -- Lock first: the count below must see what a parallel change just wrote
    PERFORM 1 FROM users WHERE id = target FOR UPDATE;
    UPDATE users SET roles = ARRAY(
      SELECT role FROM staff_role_assignments WHERE "userId" = target ORDER BY role)
    WHERE id = target;
  END LOOP;
  RETURN NULL;
END $$;

CREATE TRIGGER sync_user_roles AFTER INSERT OR UPDATE OR DELETE ON staff_role_assignments
  FOR EACH ROW EXECUTE FUNCTION sync_user_roles();

-- Turns an account with an old role into a staff account. Used here, and by
-- src/scripts/migrate-mysql-to-postgres.ts for data that comes from MySQL.
-- CLINICAL_LEAD is never given: the owner has to choose that person.
CREATE FUNCTION convert_old_role(account text, old_role text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  base text;
  candidate text;
  n int := 1;
BEGIN
  IF old_role = 'PATIENT' THEN RETURN; END IF;

  SELECT regexp_replace(split_part(lower(email), '@', 1), '[^a-z0-9._-]', '', 'g')
    INTO base FROM users WHERE id = account;
  IF length(base) < 3 THEN base := 'staff.' || base; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM users WHERE username = candidate) LOOP
    n := n + 1;
    candidate := base || n;
  END LOOP;

  UPDATE users SET "accountType" = 'STAFF', username = candidate WHERE id = account;
  INSERT INTO staff_role_assignments (id, "userId", role)
  SELECT gen_random_uuid()::text, account, r::"StaffRole"
  FROM unnest(CASE old_role
    WHEN 'ADMIN' THEN ARRAY['OWNER']
    WHEN 'RECEPTIONIST' THEN ARRAY['RECEPTIONIST', 'CASHIER']
    ELSE ARRAY[old_role] END) AS r;
END $$;

SELECT convert_old_role(id, role::text) FROM users ORDER BY "createdAt", id;

-- Staff always have a name to sign in with, and it is stored in lower case
ALTER TABLE users
  ADD CONSTRAINT users_username_check CHECK (username = lower(username)),
  ADD CONSTRAINT users_staff_username_check CHECK ("accountType" = 'PATIENT' OR username IS NOT NULL);

-- DropIndex
DROP INDEX "users_role_idx";

-- AlterTable
ALTER TABLE "users" DROP COLUMN "role";

-- DropEnum
DROP TYPE "UserRole";

-- ── Emergency access ────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "emergency_accesses" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emergency_accesses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "emergency_accesses_userId_patientProfileId_expiresAt_idx" ON "emergency_accesses"("userId", "patientProfileId", "expiresAt");

-- CreateIndex
CREATE INDEX "emergency_accesses_reviewedAt_createdAt_idx" ON "emergency_accesses"("reviewedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "emergency_accesses" ADD CONSTRAINT "emergency_accesses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_accesses" ADD CONSTRAINT "emergency_accesses_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "emergency_accesses" ADD CONSTRAINT "emergency_accesses_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Nobody reviews their own access
ALTER TABLE emergency_accesses
  ADD CONSTRAINT emergency_accesses_reviewer_check CHECK ("reviewedBy" <> "userId");

-- ── Access log ──────────────────────────────────────────────────────────

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "actorRoles" TEXT,
ADD COLUMN     "patientProfileId" TEXT;

-- DropForeignKey
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_actorId_fkey";

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "audit_logs_patientProfileId_createdAt_idx" ON "audit_logs"("patientProfileId", "createdAt" DESC);

-- The log can only grow, whichever database account the app uses
CREATE FUNCTION refuse_audit_log_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: % refused', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION refuse_audit_log_change();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_audit_log_change();
