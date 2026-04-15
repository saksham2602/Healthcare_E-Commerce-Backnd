-- Add optional phone column to saved addresses
ALTER TABLE "Address"
ADD COLUMN "phone" TEXT;

-- Backfill address phone from user profile phone where available
UPDATE "Address" AS a
SET "phone" = u."phone"
FROM "User" AS u
WHERE a."userId" = u."id"
  AND a."phone" IS NULL
  AND u."phone" IS NOT NULL
  AND btrim(u."phone") <> '';
