-- ── Search without accents ──────────────────────────────────────────────
-- "searchText" holds the searchable fields in lower case, without accents and
-- with single spaces. Fields are separated by a line break, so a search can
-- never match across two of them. toSearchTerm() in
-- src/common/utils/search-text.util.ts applies the same rules to what the
-- user types. Triggers keep the column right for every way of writing a row:
-- the app, the seed, imports and hand-written SQL.
CREATE FUNCTION to_search_text(VARIADIC parts text[]) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(
    btrim(regexp_replace(lower(unaccent(normalize(part, NFC))), '\s+', ' ', 'g')),
    E'\n' ORDER BY position), '')
  FROM unnest(parts) WITH ORDINALITY AS p(part, position)
  WHERE part IS NOT NULL AND part <> ''
$$;

CREATE FUNCTION users_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(NEW."fullName", NEW.email, NEW.phone);
  RETURN NEW;
END $$;

CREATE FUNCTION patient_profiles_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(NEW."fullName", NEW."patientCode", NEW.phone, NEW.email);
  RETURN NEW;
END $$;

CREATE FUNCTION services_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(
    NEW.name,
    NEW."serviceCode",
    CASE WHEN jsonb_typeof(NEW.tags) = 'array' THEN
      (SELECT string_agg(tag, E'\n') FROM jsonb_array_elements_text(NEW.tags) AS t(tag))
    END);
  RETURN NEW;
END $$;

CREATE FUNCTION medicines_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(NEW."brandName", NEW."genericName", NEW.code);
  RETURN NEW;
END $$;

CREATE FUNCTION icd10_codes_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchText" := to_search_text(NEW.code, NEW.name);
  RETURN NEW;
END $$;

CREATE TRIGGER search_text BEFORE INSERT OR UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_search_text();
CREATE TRIGGER search_text BEFORE INSERT OR UPDATE ON patient_profiles
  FOR EACH ROW EXECUTE FUNCTION patient_profiles_search_text();
CREATE TRIGGER search_text BEFORE INSERT OR UPDATE ON services
  FOR EACH ROW EXECUTE FUNCTION services_search_text();
CREATE TRIGGER search_text BEFORE INSERT OR UPDATE ON medicines
  FOR EACH ROW EXECUTE FUNCTION medicines_search_text();
CREATE TRIGGER search_text BEFORE INSERT OR UPDATE ON icd10_codes
  FOR EACH ROW EXECUTE FUNCTION icd10_codes_search_text();

-- ── No duplicates that differ only in letter case ───────────────────────
-- MySQL treated An@gmail.com and an@gmail.com as equal; PostgreSQL does not.
CREATE UNIQUE INDEX "users_email_lower_key" ON users (lower(email));
CREATE UNIQUE INDEX "services_name_lower_key" ON services (lower(name));
CREATE UNIQUE INDEX "services_serviceCode_lower_key" ON services (lower("serviceCode"));
CREATE UNIQUE INDEX "medicines_code_lower_key" ON medicines (lower(code));
CREATE UNIQUE INDEX "categories_code_lower_key" ON categories (lower(code));
CREATE UNIQUE INDEX "rooms_name_lower_key" ON rooms (lower(name));
