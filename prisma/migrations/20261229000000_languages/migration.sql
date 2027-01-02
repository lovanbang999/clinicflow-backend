-- AlterTable
ALTER TABLE "icd10_codes" ADD COLUMN     "nameEn" TEXT;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "code" TEXT,
ADD COLUMN     "params" JSONB;

-- AlterTable
ALTER TABLE "patient_profiles" ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'vi';

-- AlterTable
ALTER TABLE "prescription_items" ADD COLUMN     "frequencyCode" TEXT,
ADD COLUMN     "routeCode" TEXT,
ADD COLUMN     "timingCode" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'vi';

-- AlterTable
ALTER TABLE "visit_service_orders" ADD COLUMN     "serviceName" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "service_translations" (
    "serviceId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "preparationNotes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_translations_pkey" PRIMARY KEY ("serviceId","locale")
);

-- CreateTable
CREATE TABLE "category_translations" (
    "categoryId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "category_translations_pkey" PRIMARY KEY ("categoryId","locale")
);

-- CreateTable
CREATE TABLE "room_translations" (
    "roomId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_translations_pkey" PRIMARY KEY ("roomId","locale")
);

-- CreateTable
CREATE TABLE "doctor_profile_translations" (
    "doctorProfileId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "bio" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doctor_profile_translations_pkey" PRIMARY KEY ("doctorProfileId","locale")
);

-- CreateTable
CREATE TABLE "medicine_translations" (
    "medicineId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "usage" TEXT,
    "uses" TEXT,
    "sideEffects" TEXT,
    "warnings" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medicine_translations_pkey" PRIMARY KEY ("medicineId","locale")
);

-- AddForeignKey
ALTER TABLE "service_translations" ADD CONSTRAINT "service_translations_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_translations" ADD CONSTRAINT "room_translations_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_profile_translations" ADD CONSTRAINT "doctor_profile_translations_doctorProfileId_fkey" FOREIGN KEY ("doctorProfileId") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicine_translations" ADD CONSTRAINT "medicine_translations_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "medicines"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Search in every language ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION services_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(
    NEW.name,
    NEW."serviceCode",
    CASE WHEN jsonb_typeof(NEW.tags) = 'array' THEN
      (SELECT string_agg(tag, E'\n') FROM jsonb_array_elements_text(NEW.tags) AS t(tag))
    END,
    (SELECT string_agg(t.name, E'\n' ORDER BY t.locale)
     FROM service_translations t WHERE t."serviceId" = NEW.id));
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION icd10_codes_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(NEW.code, NEW.name, NEW."nameEn");
  RETURN NEW;
END $$;

-- Writing the row again makes its own trigger collect the new translations
CREATE FUNCTION refresh_service_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE services SET "searchText" = ''
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD."serviceId" ELSE NEW."serviceId" END;
  RETURN NULL;
END $$;

CREATE TRIGGER refresh_search_text AFTER INSERT OR UPDATE OR DELETE ON service_translations
  FOR EACH ROW EXECUTE FUNCTION refresh_service_search_text();

-- ── A record keeps the name the service had when it was ordered ─────────
CREATE FUNCTION visit_service_orders_service_name() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."serviceName" = '' THEN
    NEW."serviceName" := coalesce((SELECT name FROM services WHERE id = NEW."serviceId"), '');
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER service_name BEFORE INSERT ON visit_service_orders
  FOR EACH ROW EXECUTE FUNCTION visit_service_orders_service_name();

UPDATE visit_service_orders o SET "serviceName" = s.name
  FROM services s WHERE s.id = o."serviceId";
