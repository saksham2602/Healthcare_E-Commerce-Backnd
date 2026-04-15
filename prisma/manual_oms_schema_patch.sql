-- Non-destructive OMS schema sync patch for existing databases.
-- Safe to re-run due IF NOT EXISTS and guarded updates.

-- 1) Extend existing OrderStatus enum for manual lifecycle.
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'ACCEPTED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PACKED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'OUT_FOR_DELIVERY';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'RETURN_REQUESTED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'RETURNED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'REFUNDED';

-- 2) Create new OMS enums if missing.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderPaymentStatus') THEN
    CREATE TYPE "OrderPaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentMethod') THEN
    CREATE TYPE "PaymentMethod" AS ENUM ('COD', 'ONLINE');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderStatusUpdatedBy') THEN
    CREATE TYPE "OrderStatusUpdatedBy" AS ENUM ('ADMIN', 'USER', 'SYSTEM');
  END IF;
END $$;

-- 3) Add OMS columns on Order table.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentStatus" "OrderPaymentStatus" NOT NULL DEFAULT 'PENDING';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'COD';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "fullName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "phone" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "addressLine1" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "addressLine2" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "city" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "state" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "postalCode" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "country" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "discountAmount" NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "finalAmount" NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "stockCommitted" BOOLEAN NOT NULL DEFAULT FALSE;

-- 4) Add OMS snapshot columns on OrderItem table.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "productName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "variantDetails" JSONB;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "priceAtPurchase" NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "discountAtPurchase" NUMERIC(10, 2) NOT NULL DEFAULT 0;

-- Allow keeping order items even when products are removed later.
ALTER TABLE "OrderItem" ALTER COLUMN "productId" DROP NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_name = 'OrderItem'
      AND constraint_name = 'OrderItem_productId_fkey'
  ) THEN
    ALTER TABLE "OrderItem" DROP CONSTRAINT "OrderItem_productId_fkey";
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_name = 'OrderItem'
      AND constraint_name = 'OrderItem_productId_fkey'
  ) THEN
    ALTER TABLE "OrderItem"
      ADD CONSTRAINT "OrderItem_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "Product"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 5) Status history audit table.
CREATE TABLE IF NOT EXISTS "OrderStatusHistory" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "status" "OrderStatus" NOT NULL,
  "updatedBy" "OrderStatusUpdatedBy" NOT NULL,
  "updatedById" TEXT,
  "note" TEXT,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrderStatusHistory_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "OrderStatusHistory_orderId_timestamp_idx"
  ON "OrderStatusHistory"("orderId", "timestamp");
CREATE INDEX IF NOT EXISTS "OrderStatusHistory_status_timestamp_idx"
  ON "OrderStatusHistory"("status", "timestamp");

-- 6) New indexes/uniques expected by Prisma schema.
CREATE INDEX IF NOT EXISTS "Order_paymentStatus_idx" ON "Order"("paymentStatus");
CREATE INDEX IF NOT EXISTS "Order_clientRequestId_idx" ON "Order"("clientRequestId");
CREATE UNIQUE INDEX IF NOT EXISTS "Order_userId_clientRequestId_key"
  ON "Order"("userId", "clientRequestId");

-- 7) Backfill existing data to avoid null/zero behavior issues.
UPDATE "Order"
SET
  "discountAmount" = COALESCE("discount", 0),
  "finalAmount" = CASE
    WHEN COALESCE("finalAmount", 0) = 0 THEN COALESCE("total", 0)
    ELSE "finalAmount"
  END,
  "addressLine1" = CASE
    WHEN COALESCE("addressLine1", '') = '' THEN COALESCE("shippingAddress", '')
    ELSE "addressLine1"
  END,
  "fullName" = COALESCE("fullName", ''),
  "phone" = COALESCE("phone", ''),
  "city" = COALESCE("city", ''),
  "state" = COALESCE("state", ''),
  "postalCode" = COALESCE("postalCode", ''),
  "country" = COALESCE("country", '');

UPDATE "Order" o
SET "paymentStatus" = 'PAID'::"OrderPaymentStatus"
WHERE EXISTS (
  SELECT 1
  FROM "Payment" p
  WHERE p."orderId" = o."id"
    AND p."status" IN ('PAID', 'REFUNDED')
);

UPDATE "Order" o
SET "paymentStatus" = 'FAILED'::"OrderPaymentStatus"
WHERE o."paymentStatus" = 'PENDING'::"OrderPaymentStatus"
  AND EXISTS (
    SELECT 1
    FROM "Payment" p
    WHERE p."orderId" = o."id"
      AND p."status" = 'FAILED'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "Payment" p2
    WHERE p2."orderId" = o."id"
      AND p2."status" IN ('PAID', 'REFUNDED')
  );

UPDATE "OrderItem"
SET
  "priceAtPurchase" = COALESCE("unitPrice", 0),
  "discountAtPurchase" = COALESCE("unitDiscount", 0)
WHERE "priceAtPurchase" = 0 AND "discountAtPurchase" = 0;

UPDATE "OrderItem" oi
SET "productName" = p."title"
FROM "Product" p
WHERE oi."productId" = p."id"
  AND COALESCE(oi."productName", '') = '';

UPDATE "OrderItem" oi
SET "variantDetails" = jsonb_build_object(
  'form', v."form",
  'strength', v."strength",
  'packSize', v."packSize",
  'sku', v."sku",
  'mrp', v."mrp"
)
FROM "ProductVariant" v
WHERE oi."variantId" = v."id"
  AND oi."variantDetails" IS NULL;
