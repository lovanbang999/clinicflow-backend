-- Additions written before they got a signed file, to records that have one
INSERT INTO "connection_jobs" ("id", "kind", "refId", "visitId", "label")
SELECT gen_random_uuid()::text, 'SIGN_ADDENDUM', a."id", j."visitId", j."label"
FROM "medical_record_addenda" a
JOIN "connection_jobs" j ON j."kind" = 'SIGN_RECORD' AND j."refId" = a."medicalRecordId";
