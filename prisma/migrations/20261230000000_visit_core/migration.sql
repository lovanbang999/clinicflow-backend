-- The visit core: docs/adr/0001-separate-visit-from-booking.md.
-- All or nothing: a migration that stops half way would leave visits without money.
BEGIN;

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('BOOKED', 'ARRIVED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('OPEN', 'CLINICALLY_FINISHED', 'CLOSED', 'LEFT_EARLY');

-- CreateEnum
CREATE TYPE "VisitStation" AS ENUM ('WAITING_VITALS', 'WAITING_DOCTOR', 'WITH_DOCTOR', 'DIAGNOSTICS', 'AWAITING_CONCLUSION', 'CHECKOUT', 'GONE_HOME');

-- CreateEnum
CREATE TYPE "PriorityReason" AS ENUM ('AGE_75', 'UNDER_6', 'PREGNANT', 'OTHER');

-- CreateEnum
CREATE TYPE "VisitDoctorRole" AS ENUM ('IN_CHARGE', 'INVITED');

-- CreateEnum
CREATE TYPE "VisitDoctorStatus" AS ENUM ('WAITING', 'EXAMINING', 'SIGNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrderProgress" AS ENUM ('ORDERED', 'IN_PROGRESS', 'AWAITING_APPROVAL', 'APPROVED', 'SEEN', 'NOT_DONE');

-- CreateEnum
CREATE TYPE "ChargeKind" AS ENUM ('CONSULTATION', 'SERVICE', 'PROCEDURE', 'MEDICINE', 'OTHER');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('UNPAID', 'PAID', 'OWED', 'REFUNDED', 'DROPPED');

-- CreateEnum
CREATE TYPE "ReceiptKind" AS ENUM ('PAYMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "DispenseStatus" AS ENUM ('WAITING', 'READY', 'DISPENSED', 'ELSEWHERE');

-- CreateEnum
CREATE TYPE "AllergyStatus" AS ENUM ('UNKNOWN', 'NONE', 'KNOWN');

-- CreateEnum
CREATE TYPE "AllergySource" AS ENUM ('PATIENT', 'STAFF', 'OLD_TEXT');

-- CreateEnum
CREATE TYPE "VisitOutcome" AS ENUM ('STABLE_HOME', 'IMPROVED_OUTPATIENT', 'UNCHANGED', 'WORSE_TRANSFERRED', 'PATIENT_REQUEST');

-- CreateEnum
CREATE TYPE "RecordRetention" AS ENUM ('ORDINARY', 'ACCIDENT', 'DEATH');

-- DropForeignKey
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_bookingId_fkey";

-- DropForeignKey
ALTER TABLE "medical_records" DROP CONSTRAINT "medical_records_bookingId_fkey";

-- DropForeignKey
ALTER TABLE "prescriptions" DROP CONSTRAINT "prescriptions_medicalRecordId_fkey";

-- DropForeignKey
ALTER TABLE "visit_service_orders" DROP CONSTRAINT "visit_service_orders_serviceId_fkey";

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "appointment" "AppointmentStatus" NOT NULL DEFAULT 'BOOKED';

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "visitId" TEXT,
ALTER COLUMN "bookingId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "medical_records" ADD COLUMN     "advice" TEXT,
ADD COLUMN     "familyHistory" TEXT,
ADD COLUMN     "illnessHistory" TEXT,
ADD COLUMN     "organExam" JSONB,
ADD COLUMN     "outcome" "VisitOutcome",
ADD COLUMN     "preliminaryDiagnosis" TEXT,
ADD COLUMN     "respiratoryRate" INTEGER,
ADD COLUMN     "retainUntil" DATE,
ADD COLUMN     "retention" "RecordRetention" NOT NULL DEFAULT 'ORDINARY',
ADD COLUMN     "secondaryDiagnoses" JSONB,
ADD COLUMN     "signedAt" TIMESTAMP(3),
ADD COLUMN     "signedById" TEXT,
ADD COLUMN     "transferReason" TEXT,
ADD COLUMN     "transferTo" TEXT,
ADD COLUMN     "visitId" TEXT,
ALTER COLUMN "bookingId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "patient_profiles" ADD COLUMN     "allergiesAskedAt" TIMESTAMP(3),
ADD COLUMN     "allergiesAskedById" TEXT,
ADD COLUMN     "allergyStatus" "AllergyStatus" NOT NULL DEFAULT 'UNKNOWN';

-- AlterTable
ALTER TABLE "prescription_items" ADD COLUMN     "allergyReason" TEXT;

-- AlterTable
ALTER TABLE "prescriptions" ADD COLUMN     "accompaniedBy" TEXT,
ADD COLUMN     "ageMonths" INTEGER,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "dispenseStatus" "DispenseStatus" NOT NULL DEFAULT 'WAITING',
ADD COLUMN     "recordId" TEXT,
ADD COLUMN     "replaceReason" TEXT,
ADD COLUMN     "replacesId" TEXT,
ADD COLUMN     "signedAt" TIMESTAMP(3),
ADD COLUMN     "signedById" TEXT,
ADD COLUMN     "weightKg" DECIMAL(5,2),
ALTER COLUMN "medicalRecordId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "isProcedure" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "visit_service_orders" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "expectedAt" DATE,
ADD COLUMN     "notDoneReason" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "performerType" "PerformerType" NOT NULL DEFAULT 'DOCTOR',
ADD COLUMN     "progress" "OrderProgress" NOT NULL DEFAULT 'ORDERED',
ADD COLUMN     "redoReason" TEXT,
ADD COLUMN     "resultById" TEXT,
ADD COLUMN     "seenAt" TIMESTAMP(3),
ADD COLUMN     "sentOutTo" TEXT,
ADD COLUMN     "visitId" TEXT,
ALTER COLUMN "serviceId" DROP NOT NULL,
ALTER COLUMN "bookingId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "visits" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "bookingId" TEXT,
    "patientProfileId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "currentDoctorId" TEXT NOT NULL,
    "visitDate" DATE NOT NULL,
    "status" "VisitStatus" NOT NULL DEFAULT 'OPEN',
    "station" "VisitStation" NOT NULL DEFAULT 'WAITING_DOCTOR',
    "stationSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "priorityReason" "PriorityReason",
    "pregnant" BOOLEAN,
    "pausedAt" TIMESTAMP(3),
    "missedCalls" INTEGER NOT NULL DEFAULT 0,
    "directService" BOOLEAN NOT NULL DEFAULT false,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_events" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actorId" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_doctors" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "role" "VisitDoctorRole" NOT NULL,
    "status" "VisitDoctorStatus" NOT NULL DEFAULT 'WAITING',
    "seen" BOOLEAN NOT NULL DEFAULT false,
    "invitedById" TEXT,
    "question" TEXT,
    "notes" TEXT,
    "signedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_doctors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charge_items" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "kind" "ChargeKind" NOT NULL,
    "refId" TEXT,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "listPrice" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "discountReason" TEXT,
    "discountById" TEXT,
    "amount" INTEGER NOT NULL,
    "status" "ChargeStatus" NOT NULL DEFAULT 'UNPAID',
    "refundDue" BOOLEAN NOT NULL DEFAULT false,
    "invoiceItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "charge_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "kind" "ReceiptKind" NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "transactionRef" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_lines" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "listPrice" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_allergies" (
    "id" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "substance" TEXT NOT NULL,
    "reaction" TEXT,
    "source" "AllergySource" NOT NULL,
    "needsConfirming" BOOLEAN NOT NULL DEFAULT false,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patient_allergies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medical_record_snapshots" (
    "id" TEXT NOT NULL,
    "medicalRecordId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "signedById" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medical_record_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medical_record_addenda" (
    "id" TEXT NOT NULL,
    "medicalRecordId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "signedById" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medical_record_addenda_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "visits_code_key" ON "visits"("code");

-- CreateIndex
CREATE UNIQUE INDEX "visits_bookingId_key" ON "visits"("bookingId");

-- CreateIndex
CREATE INDEX "visits_patientProfileId_visitDate_idx" ON "visits"("patientProfileId", "visitDate");

-- CreateIndex
CREATE INDEX "visits_currentDoctorId_visitDate_status_idx" ON "visits"("currentDoctorId", "visitDate", "status");

-- CreateIndex
CREATE INDEX "visits_doctorId_visitDate_idx" ON "visits"("doctorId", "visitDate");

-- CreateIndex
CREATE INDEX "visits_visitDate_status_station_idx" ON "visits"("visitDate", "status", "station");

-- CreateIndex
CREATE INDEX "visit_events_visitId_createdAt_idx" ON "visit_events"("visitId", "createdAt");

-- CreateIndex
CREATE INDEX "visit_doctors_doctorId_idx" ON "visit_doctors"("doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "visit_doctors_visitId_doctorId_key" ON "visit_doctors"("visitId", "doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "charge_items_invoiceItemId_key" ON "charge_items"("invoiceItemId");

-- CreateIndex
CREATE INDEX "charge_items_visitId_idx" ON "charge_items"("visitId");

-- CreateIndex
CREATE INDEX "charge_items_status_idx" ON "charge_items"("status");

-- CreateIndex
CREATE INDEX "charge_items_refId_idx" ON "charge_items"("refId");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_number_key" ON "receipts"("number");

-- CreateIndex
CREATE INDEX "receipts_visitId_idx" ON "receipts"("visitId");

-- CreateIndex
CREATE INDEX "receipts_createdAt_idx" ON "receipts"("createdAt");

-- CreateIndex
CREATE INDEX "receipts_createdById_idx" ON "receipts"("createdById");

-- CreateIndex
CREATE INDEX "receipt_lines_receiptId_idx" ON "receipt_lines"("receiptId");

-- CreateIndex
CREATE INDEX "receipt_lines_chargeId_idx" ON "receipt_lines"("chargeId");

-- CreateIndex
CREATE INDEX "patient_allergies_patientProfileId_idx" ON "patient_allergies"("patientProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "medical_record_snapshots_medicalRecordId_key" ON "medical_record_snapshots"("medicalRecordId");

-- CreateIndex
CREATE INDEX "medical_record_addenda_medicalRecordId_idx" ON "medical_record_addenda"("medicalRecordId");

-- CreateIndex
CREATE INDEX "invoices_visitId_idx" ON "invoices"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "medical_records_visitId_key" ON "medical_records"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "prescriptions_code_key" ON "prescriptions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "prescriptions_replacesId_key" ON "prescriptions"("replacesId");

-- CreateIndex
CREATE INDEX "prescriptions_recordId_idx" ON "prescriptions"("recordId");

-- CreateIndex
CREATE INDEX "visit_service_orders_visitId_idx" ON "visit_service_orders"("visitId");

-- CreateIndex
CREATE INDEX "visit_service_orders_performerType_progress_idx" ON "visit_service_orders"("performerType", "progress");

-- AddForeignKey
ALTER TABLE "medical_records" ADD CONSTRAINT "medical_records_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_records" ADD CONSTRAINT "medical_records_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_service_orders" ADD CONSTRAINT "visit_service_orders_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_service_orders" ADD CONSTRAINT "visit_service_orders_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_medicalRecordId_fkey" FOREIGN KEY ("medicalRecordId") REFERENCES "medical_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "medical_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "prescriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_currentDoctorId_fkey" FOREIGN KEY ("currentDoctorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_events" ADD CONSTRAINT "visit_events_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_doctors" ADD CONSTRAINT "visit_doctors_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_doctors" ADD CONSTRAINT "visit_doctors_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_items" ADD CONSTRAINT "charge_items_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_items" ADD CONSTRAINT "charge_items_invoiceItemId_fkey" FOREIGN KEY ("invoiceItemId") REFERENCES "invoice_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "charge_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_allergies" ADD CONSTRAINT "patient_allergies_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_record_snapshots" ADD CONSTRAINT "medical_record_snapshots_medicalRecordId_fkey" FOREIGN KEY ("medicalRecordId") REFERENCES "medical_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_record_addenda" ADD CONSTRAINT "medical_record_addenda_medicalRecordId_fkey" FOREIGN KEY ("medicalRecordId") REFERENCES "medical_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Rules the database keeps ────────────────────────────────────────────

-- "appointment" is a coarser reading of "status": the two can never disagree.
CREATE FUNCTION bookings_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.appointment := CASE NEW.status
    WHEN 'PENDING' THEN 'BOOKED'
    WHEN 'CONFIRMED' THEN 'BOOKED'
    WHEN 'QUEUED' THEN 'BOOKED'
    WHEN 'CANCELLED' THEN 'CANCELLED'
    WHEN 'NO_SHOW' THEN 'NO_SHOW'
    ELSE 'ARRIVED' END::"AppointmentStatus";
  RETURN NEW;
END $$;
CREATE TRIGGER appointment BEFORE INSERT OR UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_appointment();

ALTER TABLE charge_items
  ADD CONSTRAINT charge_items_amount CHECK (
    quantity > 0 AND "listPrice" >= 0 AND discount BETWEEN 0 AND "listPrice"
    AND amount = "listPrice" - discount),
  ADD CONSTRAINT charge_items_discount_reason CHECK (
    discount = 0 OR coalesce("discountReason", '') <> '');
ALTER TABLE receipts ADD CONSTRAINT receipts_amount CHECK (amount >= 0);

-- A new price list never changes what somebody already owes.
CREATE FUNCTION refuse_charge_price_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."listPrice", NEW.quantity, NEW.kind, NEW."visitId")
     IS DISTINCT FROM (OLD."listPrice", OLD.quantity, OLD.kind, OLD."visitId") THEN
    RAISE EXCEPTION 'The price of a charge is fixed when it is made'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fixed_price BEFORE UPDATE ON charge_items
  FOR EACH ROW EXECUTE FUNCTION refuse_charge_price_change();

-- Receipts, events, signed copies and additions are written once. Events go
-- with their visit when a visit is deleted: that delete comes from a foreign key.
CREATE FUNCTION refuse_change_of_written() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'visit_events' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is written once and never changed', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON visit_events
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON receipt_lines
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON medical_record_snapshots
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();
CREATE TRIGGER write_once BEFORE UPDATE OR DELETE ON medical_record_addenda
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_written();

-- After signing only the copies for old screens may move, and nothing is
-- deleted before its time is up.
CREATE FUNCTION guard_signed_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  free text[] := ARRAY['visitStep', 'isFinalized', 'version', 'updatedAt'];
BEGIN
  IF OLD."signedAt" IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."retainUntil" IS NOT NULL AND OLD."retainUntil" < current_date THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'A signed record is kept until %', OLD."retainUntil"
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF to_jsonb(NEW) - free IS DISTINCT FROM to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'A signed record cannot be changed. Write an addendum'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER signed_record BEFORE UPDATE OR DELETE ON medical_records
  FOR EACH ROW EXECUTE FUNCTION guard_signed_record();

CREATE FUNCTION guard_signed_prescription() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  free text[] := ARRAY['medicalRecordId', 'dispenseStatus', 'isFulfilledInternally',
    'fulfilledAt', 'pharmacyInvoiceId', 'isPrinted', 'printedAt', 'updatedAt'];
BEGIN
  IF OLD."signedAt" IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR to_jsonb(NEW) - free IS DISTINCT FROM to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'A signed prescription cannot be changed. Write a replacement'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER signed_prescription BEFORE UPDATE OR DELETE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION guard_signed_prescription();

CREATE FUNCTION guard_signed_prescription_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM prescriptions p WHERE p."signedAt" IS NOT NULL
             AND p.id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD."prescriptionId" END,
                          CASE WHEN TG_OP <> 'DELETE' THEN NEW."prescriptionId" END)) THEN
    RAISE EXCEPTION 'A signed prescription cannot be changed. Write a replacement'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER signed_prescription BEFORE INSERT OR UPDATE OR DELETE ON prescription_items
  FOR EACH ROW EXECUTE FUNCTION guard_signed_prescription_item();

-- Screens of before Phase 6 write allergies as free text on the profile. What
-- they write becomes an entry that somebody has to confirm, so a prescription is
-- checked against it. "không", "none" and the like name no substance: ask again.
CREATE FUNCTION names_no_allergy(value text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT to_search_text(value) = '' OR to_search_text(value) ~
    '^(khong|khong co|khong ro|chua|chua co|chua ghi nhan|chua khai thac|khong ghi nhan|no|none|nil|unknown|n/a|na|nka|nkda|[-.]+)( (di ung|tien su|tien su di ung|known|allergy|allergies|thuoc|gi|di ung thuoc|di ung gi|known allergies|drug allergies))*[.!]?$'
$$;

CREATE FUNCTION allergy_text_to_list() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Set by AllergiesService, which writes the list first and then this text
  IF current_setting('sclinic.allergy_list', true) = 'on' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.allergies IS NOT DISTINCT FROM OLD.allergies THEN RETURN NULL; END IF;

  DELETE FROM patient_allergies
    WHERE "patientProfileId" = NEW.id AND source = 'OLD_TEXT' AND "needsConfirming";
  IF NOT names_no_allergy(coalesce(NEW.allergies, '')) THEN
    INSERT INTO patient_allergies
      (id, "patientProfileId", substance, source, "needsConfirming", "updatedAt")
      VALUES (gen_random_uuid(), NEW.id, btrim(NEW.allergies), 'OLD_TEXT', true, now());
    UPDATE patient_profiles SET "allergyStatus" = 'KNOWN' WHERE id = NEW.id;
  ELSIF NOT EXISTS (SELECT 1 FROM patient_allergies WHERE "patientProfileId" = NEW.id) THEN
    UPDATE patient_profiles SET "allergyStatus" = 'UNKNOWN' WHERE id = NEW.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER allergy_text AFTER INSERT OR UPDATE OF allergies ON patient_profiles
  FOR EACH ROW EXECUTE FUNCTION allergy_text_to_list();

-- ── Existing data ───────────────────────────────────────────────────────

UPDATE bookings SET status = status;

INSERT INTO patient_allergies
  (id, "patientProfileId", substance, source, "needsConfirming", "updatedAt")
  SELECT gen_random_uuid(), id, btrim(allergies), 'OLD_TEXT', true, now()
  FROM patient_profiles WHERE NOT names_no_allergy(coalesce(allergies, ''));
UPDATE patient_profiles SET "allergyStatus" = 'KNOWN'
  WHERE NOT names_no_allergy(coalesce(allergies, ''));

-- Lab orders join the other orders, with the same ids
INSERT INTO visit_service_orders
  (id, "medicalRecordId", "serviceId", "serviceName", "patientProfileId", "bookingId",
   status, "performerType", "orderedBy", "performedBy", "queueNumber", note,
   "resultText", "resultFileUrl", "isAbnormal", "abnormalNote", "resultById",
   "completedAt", "groupKey", "suggestedOrder", "createdAt", "updatedAt")
  SELECT o.id, o."medicalRecordId", o."serviceId", o."testName", o."patientProfileId",
    o."bookingId", o.status::text::"ServiceOrderStatus", 'TECHNICIAN', o."doctorId",
    coalesce(o."assignedTechnicianId", r."recordedBy"), o."queueNumber", o."testDescription",
    r."resultText", r."resultFileUrl", r."isAbnormal", r."abnormalNote", r."recordedBy",
    r."resultDate", o."groupKey", o."suggestedOrder", o."createdAt", o."updatedAt"
  FROM lab_orders o LEFT JOIN lab_results r ON r."labOrderId" = o.id;
UPDATE invoice_items SET "visitServiceOrderId" = "labOrderId" WHERE "labOrderId" IS NOT NULL;
UPDATE prescription_items SET "visitServiceOrderId" = "labOrderId"
  WHERE "labOrderId" IS NOT NULL AND "visitServiceOrderId" IS NULL;

-- One visit for each patient who arrived
CREATE TEMP TABLE old_visit ON COMMIT DROP AS
  SELECT b.id AS booking_id, b.status::text AS booking, r.id AS record_id,
    r."visitStep"::text AS step,
    b.status IN ('COMPLETED', 'CANCELLED', 'NO_SHOW') AS ended,
    EXISTS (SELECT 1 FROM visit_service_orders o WHERE o."bookingId" = b.id
            AND o.status IN ('PENDING', 'PAID', 'IN_PROGRESS')) AS has_open_orders,
    EXISTS (SELECT 1 FROM visit_service_orders o WHERE o."bookingId" = b.id
            AND o.status = 'COMPLETED') AS has_results,
    row_number() OVER (PARTITION BY b."bookingDate" ORDER BY b."createdAt", b.id) AS number
  FROM bookings b LEFT JOIN medical_records r ON r."bookingId" = b.id
  WHERE b.appointment = 'ARRIVED' OR r.id IS NOT NULL
    OR EXISTS (SELECT 1 FROM invoices i WHERE i."bookingId" = b.id AND i.status = 'PAID');

INSERT INTO visits
  (id, code, "bookingId", "patientProfileId", "doctorId", "currentDoctorId", "visitDate",
   status, station, "stationSince", urgent, "directService", "arrivedAt", "seenAt",
   "endedAt", "endReason", "createdById", "createdAt", "updatedAt")
  SELECT gen_random_uuid(),
    'V-' || to_char(b."bookingDate", 'YYYYMMDD') || '-' || lpad(o.number::text, 4, '0'),
    b.id, b."patientProfileId", b."doctorId", b."doctorId", b."bookingDate",
    CASE WHEN o.booking = 'COMPLETED' THEN 'CLINICALLY_FINISHED'
         WHEN o.ended THEN 'LEFT_EARLY' ELSE 'OPEN' END::"VisitStatus",
    CASE WHEN o.booking = 'COMPLETED' THEN 'CHECKOUT'
         WHEN o.ended THEN 'GONE_HOME'
         WHEN o.has_open_orders THEN 'DIAGNOSTICS'
         WHEN o.booking = 'IN_PROGRESS' THEN 'WITH_DOCTOR'
         WHEN o.has_results THEN 'AWAITING_CONCLUSION'
         ELSE 'WAITING_DOCTOR' END::"VisitStation",
    b."updatedAt", b.priority <> 'NORMAL', b."bookingMode" = 'DIRECT_SERVICE',
    coalesce(b."checkedInAt", b."createdAt"), r."symptomsAt",
    CASE WHEN o.ended THEN b."updatedAt" END,
    CASE WHEN o.ended AND o.booking <> 'COMPLETED' THEN coalesce(b."cancelReason", o.booking) END,
    b."bookedBy", b."createdAt", now()
  FROM old_visit o JOIN bookings b ON b.id = o.booking_id
    LEFT JOIN medical_records r ON r.id = o.record_id;
INSERT INTO sequence_counters (id, key, value, "updatedAt")
  SELECT gen_random_uuid(), 'V-' || to_char("visitDate", 'YYYYMMDD') || '-', count(*), now()
  FROM visits GROUP BY "visitDate";

UPDATE medical_records r SET "visitId" = v.id FROM visits v WHERE v."bookingId" = r."bookingId";
UPDATE visit_service_orders o SET "visitId" = v.id FROM visits v WHERE v."bookingId" = o."bookingId";
UPDATE invoices i SET "visitId" = v.id FROM visits v WHERE v."bookingId" = i."bookingId";

UPDATE visit_service_orders o SET
  progress = CASE o.status
    WHEN 'IN_PROGRESS' THEN 'IN_PROGRESS'
    WHEN 'CANCELLED' THEN 'NOT_DONE'
    WHEN 'COMPLETED' THEN CASE WHEN r."visitStep" IN ('DIAGNOSED', 'PRESCRIBED', 'COMPLETED')
      THEN 'SEEN' ELSE 'APPROVED' END
    ELSE 'ORDERED' END::"OrderProgress",
  "resultById" = CASE WHEN o.status = 'COMPLETED' THEN coalesce(o."resultById", o."performedBy") END
  FROM medical_records r WHERE r.id = o."medicalRecordId";

INSERT INTO visit_doctors (id, "visitId", "doctorId", role, status, seen, "createdAt", "updatedAt")
  SELECT gen_random_uuid(), id, "doctorId", 'IN_CHARGE',
    CASE WHEN status = 'CLINICALLY_FINISHED' THEN 'SIGNED'
         WHEN status = 'LEFT_EARLY' THEN 'CANCELLED'
         WHEN station = 'WITH_DOCTOR' THEN 'EXAMINING' ELSE 'WAITING' END::"VisitDoctorStatus",
    "seenAt" IS NOT NULL OR station = 'WITH_DOCTOR', "createdAt", now()
  FROM visits;

-- Charges: every line of an invoice, with its share of the invoice's discount
WITH line AS (
  SELECT t.id, i."visitId", i."invoiceType", i.status AS invoice, t."itemName", t.quantity,
    t."visitServiceOrderId", round(t."totalPrice")::int AS price, i."discountAmount" AS off,
    sum(t."totalPrice") OVER (PARTITION BY i.id) AS total,
    sum(t."totalPrice") OVER (PARTITION BY i.id ORDER BY t."sortOrder", t.id) AS upto,
    t."totalPrice" AS own, v.status AS visit, t."createdAt",
    CASE WHEN i.status NOT IN ('PAID', 'REFUNDED') THEN coalesce(
      (SELECT sum(p."amountPaid") FROM payments p WHERE p."invoiceId" = i.id), 0) ELSE 0 END AS advance
  FROM invoice_items t JOIN invoices i ON i.id = t."invoiceId" JOIN visits v ON v.id = i."visitId"
  WHERE i.status <> 'CANCELLED'
), priced AS (
  SELECT *, CASE WHEN total > 0 THEN least(price, (round((off + advance) * upto / total)
    - round((off + advance) * (upto - own) / total))::int) ELSE 0 END AS discount
  FROM line
)
INSERT INTO charge_items
  (id, "visitId", kind, "refId", name, quantity, "listPrice", discount, "discountReason",
   amount, status, "invoiceItemId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), "visitId",
    CASE "invoiceType" WHEN 'PHARMACY' THEN 'MEDICINE'
      WHEN 'CONSULTATION' THEN CASE WHEN "visitServiceOrderId" IS NULL THEN 'CONSULTATION' ELSE 'SERVICE' END
      ELSE CASE WHEN "visitServiceOrderId" IS NULL THEN 'OTHER' ELSE 'SERVICE' END END::"ChargeKind",
    "visitServiceOrderId", "itemName", quantity, price, discount,
    CASE WHEN discount > 0 THEN CASE WHEN advance > 0 THEN 'Đã giảm hoặc đã trả trước khi chuyển dữ liệu'
      ELSE 'Đã giảm trước khi chuyển dữ liệu' END END,
    price - discount,
    CASE WHEN invoice = 'PAID' THEN 'PAID' WHEN invoice = 'REFUNDED' THEN 'REFUNDED'
      WHEN visit = 'OPEN' THEN 'UNPAID' ELSE 'OWED' END::"ChargeStatus",
    id, "createdAt", now()
  FROM priced;

-- Orders nobody had billed yet
INSERT INTO charge_items
  (id, "visitId", kind, "refId", name, "listPrice", amount, status, "createdAt", "updatedAt")
  SELECT gen_random_uuid(), o."visitId", 'SERVICE', o.id, o."serviceName",
    round(coalesce(s.price, 0))::int, round(coalesce(s.price, 0))::int,
    CASE WHEN coalesce(s.price, 0) = 0 OR o.status = 'PAID' THEN 'PAID' WHEN v.status = 'OPEN' THEN 'UNPAID'
      WHEN o.progress = 'ORDERED' THEN 'DROPPED' ELSE 'OWED' END::"ChargeStatus",
    o."createdAt", now()
  FROM visit_service_orders o JOIN visits v ON v.id = o."visitId"
    LEFT JOIN services s ON s.id = o."serviceId"
  WHERE o.progress <> 'NOT_DONE'
    AND NOT EXISTS (SELECT 1 FROM charge_items c WHERE c."refId" = o.id);

-- One receipt for each payment. Its lines are known when it paid the whole invoice.
WITH numbered AS (
  SELECT p.*, i."visitId", to_char(p."paidAt" + interval '7 hours', 'YYMMDD') AS day,
    count(*) OVER (PARTITION BY p."invoiceId") AS per_invoice,
    row_number() OVER (PARTITION BY to_char(p."paidAt" + interval '7 hours', 'YYMMDD')
      ORDER BY p."paidAt", p.id) AS number
  FROM payments p JOIN invoices i ON i.id = p."invoiceId" WHERE i."visitId" IS NOT NULL
)
INSERT INTO receipts
  (id, number, "visitId", kind, method, amount, "transactionRef", note, "createdById", "createdAt")
  SELECT id, 'PT' || day || '-' || lpad(number::text, 4, '0'), "visitId", 'PAYMENT',
    "paymentMethod", round("amountPaid")::int, "transactionRef", notes, "confirmedBy", "paidAt"
  FROM numbered;
INSERT INTO sequence_counters (id, key, value, "updatedAt")
  SELECT gen_random_uuid(), split_part(number, '-', 1) || '-', count(*), now()
  FROM receipts GROUP BY split_part(number, '-', 1);
INSERT INTO receipt_lines (id, "receiptId", "chargeId", name, quantity, "listPrice", discount, amount)
  SELECT gen_random_uuid(), p.id, c.id, c.name, c.quantity, c."listPrice", c.discount, c.amount
  FROM payments p JOIN receipts q ON q.id = p.id JOIN invoice_items t ON t."invoiceId" = p."invoiceId"
    JOIN charge_items c ON c."invoiceItemId" = t.id
  WHERE c.status = 'PAID'
    AND (SELECT count(*) FROM payments x WHERE x."invoiceId" = p."invoiceId") = 1;

-- Medicine: what was not handed out by the end of that day was bought elsewhere
UPDATE prescriptions p SET "recordId" = p."medicalRecordId",
  "dispenseStatus" = CASE WHEN p."isFulfilledInternally" THEN 'DISPENSED'
    WHEN p."isFulfilledInternally" = false OR v."visitDate" < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    THEN 'ELSEWHERE' ELSE 'WAITING' END::"DispenseStatus"
  FROM medical_records r JOIN visits v ON v.id = r."visitId" WHERE r.id = p."medicalRecordId";

UPDATE visits v SET status = 'CLOSED', station = 'GONE_HOME'
  WHERE status = 'CLINICALLY_FINISHED' AND (
    v."visitDate" < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    OR NOT EXISTS (SELECT 1 FROM charge_items c WHERE c."visitId" = v.id AND c.status IN ('UNPAID', 'OWED'))
      AND NOT EXISTS (SELECT 1 FROM medical_records r JOIN prescriptions p ON p."medicalRecordId" = r.id
        WHERE r."visitId" = v.id AND p."dispenseStatus" IN ('WAITING', 'READY')));

INSERT INTO visit_events (id, "visitId", type, detail)
  SELECT gen_random_uuid(), v.id, 'MIGRATED',
    jsonb_build_object('bookingStatus', o.booking, 'visitStep', o.step)
  FROM visits v JOIN old_visit o ON o.booking_id = v."bookingId";

-- No screen measures vital signs or approves results before Phase 6. Without
-- these two rows every patient would wait there for ever.
INSERT INTO system_configs (id, key, value, "dataType", category, description, "createdAt", "updatedAt") VALUES
  (gen_random_uuid(), 'flow.vitals', 'false', 'boolean', 'FLOW',
   'Turn on when the vital signs screen is live (Phase 6)', now(), now()),
  (gen_random_uuid(), 'flow.approveResults', 'false', 'boolean', 'FLOW',
   'Turn on when the screen to approve results is live (Phase 6)', now(), now());

COMMIT;
