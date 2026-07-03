-- Enable auto-sync by default going forward.
ALTER TABLE "data_sources" ALTER COLUMN "autoSyncEnabled" SET DEFAULT true;

-- Backfill: flip on for existing ACTIVE data sources.
-- DISABLED / ERROR / DRAFT залишаємо як є — власник має свідомо їх активувати.
UPDATE "data_sources"
SET "autoSyncEnabled" = true
WHERE "status" = 'ACTIVE'
  AND "autoSyncEnabled" = false;
