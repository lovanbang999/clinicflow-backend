-- Phase 6: what the staff screens need. All or nothing.
BEGIN;

-- CreateEnum
CREATE TYPE "ValueFlag" AS ENUM ('NORMAL', 'LOW', 'HIGH', 'CRITICAL_LOW', 'CRITICAL_HIGH');

-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('DRUG_REACTION', 'MEDICATION_ERROR', 'WRONG_IDENTITY', 'PROCEDURE', 'FALL', 'EQUIPMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('WAITING', 'CONFIRMED', 'REVIEWED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RequestDecision" AS ENUM ('WAITING', 'APPROVED', 'CHANGED', 'POSTPONED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CallKind" AS ENUM ('DOCTOR_AWAY', 'REMINDER', 'FOLLOW_UP', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "CallResult" AS ENUM ('WILL_COME', 'RESCHEDULED', 'CANCELLED', 'BOOKED', 'WILL_CALL', 'NO_THANKS', 'STOP_CALLING', 'NO_ANSWER', 'TEXT_SENT');

-- CreateEnum
CREATE TYPE "DayPart" AS ENUM ('MORNING', 'AFTERNOON');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REFUSED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REFUSED', 'DROPPED');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('OPEN', 'CLOSED', 'HANDED_OVER');

-- CreateEnum
CREATE TYPE "TaxInvoiceKind" AS ENUM ('SINGLE', 'DAILY', 'ADJUSTMENT', 'REPLACEMENT');

-- CreateEnum
CREATE TYPE "TaxInvoiceStatus" AS ENUM ('WAITING', 'SENT', 'REPLACED');

-- CreateEnum
CREATE TYPE "InteractionLevel" AS ENUM ('WARN', 'BLOCK');

-- CreateEnum
CREATE TYPE "StockMovementKind" AS ENUM ('OPENING', 'RECEIVED', 'DISPENSED', 'COUNTED', 'WRITTEN_OFF');

-- AlterTable
ALTER TABLE "doctor_break_times" ADD COLUMN     "leaveId" TEXT;

-- AlterTable
ALTER TABLE "doctor_off_days" ADD COLUMN     "leaveId" TEXT;

-- AlterTable
ALTER TABLE "medical_records" ADD COLUMN     "diastolic" INTEGER,
ADD COLUMN     "systolic" INTEGER,
ADD COLUMN     "transferLetter" JSONB;

-- AlterTable
ALTER TABLE "patient_profiles" ADD COLUMN     "allowsReminders" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allowsStatistics" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dataNoticeAt" TIMESTAMP(3),
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "nationality" TEXT,
ADD COLUMN     "workplace" TEXT;

-- AlterTable
ALTER TABLE "prescription_items" ADD COLUMN     "interactionReason" TEXT;

-- AlterTable
ALTER TABLE "receipts" ADD COLUMN     "cashGiven" INTEGER,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "shiftId" TEXT;

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "fastingHours" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "invasive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "needsSample" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "observeMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "radiation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "usesMedicine" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "visit_service_orders" ADD COLUMN     "carrier" TEXT,
ADD COLUMN     "explanation" TEXT,
ADD COLUMN     "files" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "previousResults" JSONB,
ADD COLUMN     "radiationReason" TEXT,
ADD COLUMN     "repeatReason" TEXT,
ADD COLUMN     "sampleCode" TEXT,
ADD COLUMN     "sampledAt" TIMESTAMP(3),
ADD COLUMN     "sampledById" TEXT,
ADD COLUMN     "sentOutAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "visits" ADD COLUMN     "patientNotes" TEXT;

-- CreateTable
CREATE TABLE "service_parameters" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameEn" TEXT,
    "unit" TEXT NOT NULL,
    "low" DECIMAL(12,3),
    "high" DECIMAL(12,3),
    "criticalLow" DECIMAL(12,3),
    "criticalHigh" DECIMAL(12,3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "service_parameters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_result_values" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameEn" TEXT,
    "unit" TEXT NOT NULL,
    "low" DECIMAL(12,3),
    "high" DECIMAL(12,3),
    "value" DECIMAL(12,3) NOT NULL,
    "flag" "ValueFlag" NOT NULL DEFAULT 'NORMAL',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "order_result_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "critical_alerts" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "finding" TEXT NOT NULL,
    "raisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "raisedById" TEXT NOT NULL,
    "calledAt" TIMESTAMP(3),
    "calledById" TEXT,
    "calledTo" TEXT,
    "calledHow" TEXT,
    "readBack" BOOLEAN NOT NULL DEFAULT false,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "action" TEXT,
    "escalatedAt" TIMESTAMP(3),

    CONSTRAINT "critical_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procedure_records" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "consentBy" TEXT,
    "consentRelation" TEXT,
    "note" TEXT,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneById" TEXT NOT NULL,
    "observeUntil" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,
    "endedEarlyReason" TEXT,
    "reaction" TEXT,

    CONSTRAINT "procedure_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procedure_medicines" (
    "id" TEXT NOT NULL,
    "procedureId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dose" TEXT,
    "lot" TEXT,
    "expiry" DATE,

    CONSTRAINT "procedure_medicines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "level" TEXT NOT NULL,
    "visitId" TEXT,
    "orderId" TEXT,
    "patientProfileId" TEXT,
    "what" TEXT NOT NULL,
    "place" TEXT,
    "medicine" TEXT,
    "suggestion" TEXT,
    "toldDoctor" BOOLEAN NOT NULL DEFAULT false,
    "toldPatient" BOOLEAN NOT NULL DEFAULT false,
    "toldFamily" BOOLEAN NOT NULL DEFAULT false,
    "witness" TEXT,
    "action" TEXT,
    "happenedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reportedById" TEXT NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_requests" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "hasSymptoms" BOOLEAN,
    "mayBePregnant" BOOLEAN,
    "hasDiabetes" BOOLEAN,
    "note" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'WAITING',
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" TEXT,
    "callNote" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_request_items" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "decision" "RequestDecision" NOT NULL DEFAULT 'WAITING',
    "changedToServiceId" TEXT,
    "changedToName" TEXT,
    "reason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "service_request_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_tasks" (
    "id" TEXT NOT NULL,
    "kind" "CallKind" NOT NULL,
    "key" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "bookingId" TEXT,
    "doctorId" TEXT,
    "leaveId" TEXT,
    "dueDate" DATE NOT NULL,
    "doneAt" TIMESTAMP(3),
    "result" "CallResult",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "call_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_attempts" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "result" "CallResult" NOT NULL,
    "note" TEXT,
    "byId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "call_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_leaves" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "part" "DayPart",
    "reason" TEXT NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "refuseReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_relatives" (
    "id" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "phone" TEXT,
    "isGuardian" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_relatives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_merges" (
    "id" TEXT NOT NULL,
    "keptId" TEXT NOT NULL,
    "goneId" TEXT NOT NULL,
    "goneCode" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "moved" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "byId" TEXT NOT NULL,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,

    CONSTRAINT "patient_merges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "not_duplicates" (
    "oneId" TEXT NOT NULL,
    "otherId" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "not_duplicates_pkey" PRIMARY KEY ("oneId","otherId")
);

-- CreateTable
CREATE TABLE "discount_requests" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "percent" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "discount_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_prints" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_prints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_shifts" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "cashierId" TEXT NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openingCash" INTEGER NOT NULL,
    "expectedOpening" INTEGER NOT NULL,
    "openingNote" TEXT,
    "closedAt" TIMESTAMP(3),
    "denominations" JSONB,
    "countedCash" INTEGER,
    "expectedCash" INTEGER,
    "countedTransfer" INTEGER,
    "expectedTransfer" INTEGER,
    "countedCard" INTEGER,
    "expectedCard" INTEGER,
    "differenceReason" TEXT,
    "leftInDrawer" INTEGER,
    "receiverId" TEXT,
    "receivedAt" TIMESTAMP(3),

    CONSTRAINT "cash_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_invoices" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "TaxInvoiceKind" NOT NULL,
    "status" "TaxInvoiceStatus" NOT NULL DEFAULT 'WAITING',
    "day" DATE NOT NULL,
    "visitId" TEXT,
    "buyerName" TEXT,
    "buyerTaxCode" TEXT,
    "buyerAddress" TEXT,
    "buyerEmail" TEXT,
    "amount" INTEGER NOT NULL,
    "reason" TEXT,
    "originalId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_invoice_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "receiptLineId" TEXT,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "tax_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drug_interactions" (
    "id" TEXT NOT NULL,
    "one" TEXT NOT NULL,
    "other" TEXT NOT NULL,
    "level" "InteractionLevel" NOT NULL DEFAULT 'WARN',
    "effect" TEXT NOT NULL,

    CONSTRAINT "drug_interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifiable_diseases" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "notifiable_diseases_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "disease_reports" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detectedById" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3),
    "reportedById" TEXT,
    "reportedHow" TEXT,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "disease_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicine_batches" (
    "id" TEXT NOT NULL,
    "medicineId" TEXT NOT NULL,
    "lot" TEXT NOT NULL,
    "expiry" DATE,
    "quantity" INTEGER NOT NULL,
    "supplierBill" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedById" TEXT,
    "heldAt" TIMESTAMP(3),
    "heldById" TEXT,
    "holdReason" TEXT,
    "holdDocument" TEXT,

    CONSTRAINT "medicine_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "kind" "StockMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "prescriptionItemId" TEXT,
    "visitId" TEXT,
    "reason" TEXT,
    "byId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recall_calls" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "patientProfileId" TEXT NOT NULL,
    "reached" BOOLEAN NOT NULL,
    "note" TEXT,
    "byId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recall_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicine_questions" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "prescriptionId" TEXT NOT NULL,
    "medicineName" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "askedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answer" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "medicine_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_parameters_serviceId_code_key" ON "service_parameters"("serviceId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "order_result_values_orderId_code_key" ON "order_result_values"("orderId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "critical_alerts_orderId_key" ON "critical_alerts"("orderId");

-- CreateIndex
CREATE INDEX "critical_alerts_acknowledgedAt_raisedAt_idx" ON "critical_alerts"("acknowledgedAt", "raisedAt");

-- CreateIndex
CREATE INDEX "critical_alerts_doctorId_idx" ON "critical_alerts"("doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "procedure_records_orderId_key" ON "procedure_records"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_number_key" ON "incidents"("number");

-- CreateIndex
CREATE INDEX "incidents_status_idx" ON "incidents"("status");

-- CreateIndex
CREATE UNIQUE INDEX "service_requests_bookingId_key" ON "service_requests"("bookingId");

-- CreateIndex
CREATE INDEX "service_requests_status_idx" ON "service_requests"("status");

-- CreateIndex
CREATE UNIQUE INDEX "service_request_items_requestId_serviceId_key" ON "service_request_items"("requestId", "serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "call_tasks_key_key" ON "call_tasks"("key");

-- CreateIndex
CREATE INDEX "call_tasks_doneAt_dueDate_idx" ON "call_tasks"("doneAt", "dueDate");

-- CreateIndex
CREATE INDEX "call_tasks_patientProfileId_idx" ON "call_tasks"("patientProfileId");

-- CreateIndex
CREATE INDEX "call_attempts_taskId_idx" ON "call_attempts"("taskId");

-- CreateIndex
CREATE INDEX "doctor_leaves_doctorId_fromDate_idx" ON "doctor_leaves"("doctorId", "fromDate");

-- CreateIndex
CREATE INDEX "doctor_leaves_status_idx" ON "doctor_leaves"("status");

-- CreateIndex
CREATE INDEX "patient_relatives_patientProfileId_idx" ON "patient_relatives"("patientProfileId");

-- CreateIndex
CREATE INDEX "patient_merges_goneCode_idx" ON "patient_merges"("goneCode");

-- CreateIndex
CREATE INDEX "discount_requests_status_idx" ON "discount_requests"("status");

-- CreateIndex
CREATE INDEX "discount_requests_visitId_idx" ON "discount_requests"("visitId");

-- CreateIndex
CREATE INDEX "receipt_prints_receiptId_idx" ON "receipt_prints"("receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "cash_shifts_number_key" ON "cash_shifts"("number");

-- CreateIndex
CREATE INDEX "cash_shifts_cashierId_status_idx" ON "cash_shifts"("cashierId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "tax_invoices_number_key" ON "tax_invoices"("number");

-- CreateIndex
CREATE INDEX "tax_invoices_day_idx" ON "tax_invoices"("day");

-- CreateIndex
CREATE INDEX "tax_invoices_visitId_idx" ON "tax_invoices"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "tax_invoice_lines_receiptLineId_key" ON "tax_invoice_lines"("receiptLineId");

-- CreateIndex
CREATE UNIQUE INDEX "drug_interactions_one_other_key" ON "drug_interactions"("one", "other");

-- CreateIndex
CREATE INDEX "disease_reports_reportedAt_idx" ON "disease_reports"("reportedAt");

-- CreateIndex
CREATE UNIQUE INDEX "disease_reports_visitId_code_key" ON "disease_reports"("visitId", "code");

-- CreateIndex
CREATE INDEX "medicine_batches_expiry_idx" ON "medicine_batches"("expiry");

-- CreateIndex
CREATE UNIQUE INDEX "medicine_batches_medicineId_lot_key" ON "medicine_batches"("medicineId", "lot");

-- CreateIndex
CREATE INDEX "stock_movements_batchId_idx" ON "stock_movements"("batchId");

-- CreateIndex
CREATE INDEX "stock_movements_visitId_idx" ON "stock_movements"("visitId");

-- CreateIndex
CREATE INDEX "recall_calls_batchId_idx" ON "recall_calls"("batchId");

-- CreateIndex
CREATE INDEX "medicine_questions_visitId_idx" ON "medicine_questions"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_idempotencyKey_key" ON "receipts"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "visit_service_orders_sampleCode_key" ON "visit_service_orders"("sampleCode");

-- AddForeignKey
ALTER TABLE "patient_profiles" ADD CONSTRAINT "patient_profiles_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "patient_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "cash_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_parameters" ADD CONSTRAINT "service_parameters_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_result_values" ADD CONSTRAINT "order_result_values_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "visit_service_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "critical_alerts" ADD CONSTRAINT "critical_alerts_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "visit_service_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_records" ADD CONSTRAINT "procedure_records_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "visit_service_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_medicines" ADD CONSTRAINT "procedure_medicines_procedureId_fkey" FOREIGN KEY ("procedureId") REFERENCES "procedure_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_request_items" ADD CONSTRAINT "service_request_items_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_attempts" ADD CONSTRAINT "call_attempts_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "call_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_relatives" ADD CONSTRAINT "patient_relatives_patientProfileId_fkey" FOREIGN KEY ("patientProfileId") REFERENCES "patient_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_prints" ADD CONSTRAINT "receipt_prints_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_invoices" ADD CONSTRAINT "tax_invoices_originalId_fkey" FOREIGN KEY ("originalId") REFERENCES "tax_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_invoice_lines" ADD CONSTRAINT "tax_invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "tax_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_invoice_lines" ADD CONSTRAINT "tax_invoice_lines_receiptLineId_fkey" FOREIGN KEY ("receiptLineId") REFERENCES "receipt_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disease_reports" ADD CONSTRAINT "disease_reports_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicine_batches" ADD CONSTRAINT "medicine_batches_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "medicines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "medicine_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_prescriptionItemId_fkey" FOREIGN KEY ("prescriptionItemId") REFERENCES "prescription_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall_calls" ADD CONSTRAINT "recall_calls_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "medicine_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicine_questions" ADD CONSTRAINT "medicine_questions_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Rules the database keeps ────────────────────────────────────────────

ALTER TABLE medicine_batches ADD CONSTRAINT medicine_batches_quantity CHECK (quantity >= 0);
ALTER TABLE cash_shifts ADD CONSTRAINT cash_shifts_amounts CHECK (
  "openingCash" >= 0 AND coalesce("countedCash", 0) >= 0
  AND coalesce("leftInDrawer", 0) BETWEEN 0 AND coalesce("countedCash", 0));
ALTER TABLE doctor_leaves ADD CONSTRAINT doctor_leaves_days CHECK ("toDate" >= "fromDate");
ALTER TABLE discount_requests ADD CONSTRAINT discount_requests_percent CHECK (percent BETWEEN 1 AND 100);

-- One drawer open per cashier, one open question per visit
CREATE UNIQUE INDEX cash_shifts_one_open ON cash_shifts ("cashierId") WHERE status = 'OPEN';
CREATE UNIQUE INDEX medicine_batches_lot_any_case ON medicine_batches ("medicineId", lower(lot));
CREATE UNIQUE INDEX discount_requests_one_pending ON discount_requests ("visitId") WHERE status = 'PENDING';

-- medicines."stockQuantity" is the sum of the batches that may be handed out.
-- Only the batches are written; this column follows them.
CREATE FUNCTION medicine_stock_follows_batches() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  medicine text := CASE WHEN TG_OP = 'DELETE' THEN OLD."medicineId" ELSE NEW."medicineId" END;
BEGIN
  UPDATE medicines SET "stockQuantity" = (
    SELECT coalesce(sum(quantity), 0) FROM medicine_batches
    WHERE "medicineId" = medicine AND "heldAt" IS NULL)
  WHERE id = medicine;
  RETURN NULL;
END $$;
CREATE TRIGGER stock AFTER INSERT OR UPDATE OR DELETE ON medicine_batches
  FOR EACH ROW EXECUTE FUNCTION medicine_stock_follows_batches();

-- A medicine that is added with stock starts with one batch
CREATE FUNCTION medicine_opening_batch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  batch text := gen_random_uuid();
BEGIN
  IF NEW."stockQuantity" > 0 THEN
    INSERT INTO medicine_batches (id, "medicineId", lot, quantity)
      VALUES (batch, NEW.id, 'OPENING', NEW."stockQuantity");
    INSERT INTO stock_movements (id, "batchId", kind, quantity)
      VALUES (gen_random_uuid(), batch, 'OPENING', NEW."stockQuantity");
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER opening_batch AFTER INSERT ON medicines
  FOR EACH ROW EXECUTE FUNCTION medicine_opening_batch();

CREATE FUNCTION guard_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."batchId", NEW.kind, NEW.quantity) IS DISTINCT FROM (OLD."batchId", OLD.kind, OLD.quantity) THEN
    RAISE EXCEPTION 'stock_movements is written once and never changed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER write_once BEFORE UPDATE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION guard_stock_movement();

-- The national ID is searched too
CREATE OR REPLACE FUNCTION patient_profiles_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(NEW."fullName", NEW."patientCode", NEW.phone, NEW.email, NEW."nationalId");
  RETURN NEW;
END $$;

-- Two profiles of one person are joined: signed papers move to the profile that
-- stays. What was signed is in the snapshot, which does not change.
CREATE OR REPLACE FUNCTION guard_signed_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  free text[] := ARRAY['patientProfileId', 'visitStep', 'isFinalized', 'version', 'updatedAt'];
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
CREATE OR REPLACE FUNCTION guard_signed_prescription() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  free text[] := ARRAY['patientProfileId', 'medicalRecordId', 'dispenseStatus', 'isFulfilledInternally',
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

-- ── Existing data ───────────────────────────────────────────────────────

INSERT INTO medicine_batches (id, "medicineId", lot, quantity)
  SELECT gen_random_uuid(), id, 'OPENING', "stockQuantity" FROM medicines WHERE "stockQuantity" > 0;
INSERT INTO stock_movements (id, "batchId", kind, quantity)
  SELECT gen_random_uuid(), id, 'OPENING', quantity FROM medicine_batches;

-- Blood pressure becomes two numbers, in signed records too: the text stays as it was
ALTER TABLE medical_records DISABLE TRIGGER signed_record;
UPDATE medical_records SET
  systolic = (regexp_match("bloodPressure", '^\s*(\d{2,3})\s*/\s*(\d{2,3})'))[1]::int,
  diastolic = (regexp_match("bloodPressure", '^\s*(\d{2,3})\s*/\s*(\d{2,3})'))[2]::int
  WHERE "bloodPressure" ~ '^\s*\d{2,3}\s*/\s*\d{2,3}';
ALTER TABLE medical_records ENABLE TRIGGER signed_record;

UPDATE patient_profiles SET "searchText" = '';

-- Phase 5 left these off until the two screens exist. Now they do.
UPDATE system_configs SET value = 'true', description = NULL
  WHERE key IN ('flow.vitals', 'flow.approveResults');

COMMIT;
