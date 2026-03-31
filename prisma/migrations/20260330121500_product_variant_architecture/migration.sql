-- CreateEnum
CREATE TYPE "ProductVariantForm" AS ENUM ('TABLET', 'SYRUP', 'CAPSULE', 'CREAM', 'DEVICE');

-- AlterTable
ALTER TABLE "Product"
ADD COLUMN "brand" TEXT,
ADD COLUMN "composition" TEXT,
ADD COLUMN "medicalInfo" JSONB,
ALTER COLUMN "price" SET DEFAULT 0,
ALTER COLUMN "stock" SET DEFAULT 0;

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "form" "ProductVariantForm" NOT NULL,
    "strength" TEXT NOT NULL,
    "packSize" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "mrp" DECIMAL(10,2) NOT NULL,
    "stock" INTEGER NOT NULL,
    "sku" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "manufactureDate" TIMESTAMP(3),
    "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "requiresPrescription" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "CartItem"
ADD COLUMN "variantId" TEXT,
ALTER COLUMN "productId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "OrderItem"
ADD COLUMN "variantId" TEXT;

-- Backfill default variant rows for existing products.
INSERT INTO "ProductVariant" (
    "id",
    "productId",
    "form",
    "strength",
    "packSize",
    "price",
    "mrp",
    "stock",
    "sku",
    "expiryDate",
    "manufactureDate",
    "images",
    "requiresPrescription",
    "isActive",
    "createdAt",
    "updatedAt"
)
SELECT
    ('pv_legacy_' || p."id") AS "id",
    p."id" AS "productId",
    'TABLET'::"ProductVariantForm" AS "form",
    'N/A' AS "strength",
    '1 unit' AS "packSize",
    p."price" AS "price",
    (p."price" + COALESCE(p."discount", 0)) AS "mrp",
    p."stock" AS "stock",
    (COALESCE(NULLIF(p."slug", ''), p."id") || '-LEGACY') AS "sku",
    (CURRENT_TIMESTAMP + INTERVAL '365 days') AS "expiryDate",
    (CURRENT_TIMESTAMP - INTERVAL '30 days') AS "manufactureDate",
    COALESCE(p."images", ARRAY[]::TEXT[]) AS "images",
    false AS "requiresPrescription",
    true AS "isActive",
    p."createdAt" AS "createdAt",
    p."updatedAt" AS "updatedAt"
FROM "Product" p
WHERE NOT EXISTS (
    SELECT 1 FROM "ProductVariant" pv WHERE pv."productId" = p."id"
);

-- Backfill cart variant references.
UPDATE "CartItem" ci
SET "variantId" = (
    SELECT pv."id"
    FROM "ProductVariant" pv
    WHERE pv."productId" = ci."productId"
    ORDER BY pv."createdAt" ASC
    LIMIT 1
)
WHERE ci."variantId" IS NULL
  AND ci."productId" IS NOT NULL;

-- Backfill order item variant references.
UPDATE "OrderItem" oi
SET "variantId" = (
    SELECT pv."id"
    FROM "ProductVariant" pv
    WHERE pv."productId" = oi."productId"
    ORDER BY pv."createdAt" ASC
    LIMIT 1
)
WHERE oi."variantId" IS NULL;

-- Ensure legacy product snapshots remain aligned for old API consumers.
UPDATE "Product" p
SET
    "price" = s."minPrice",
    "discount" = LEAST(GREATEST(s."maxMrp" - s."minPrice", 0), 999.99),
    "stock" = s."totalStock",
    "images" = COALESCE(p."images", ARRAY[]::TEXT[])
FROM (
    SELECT
        pv."productId",
        MIN(pv."price") AS "minPrice",
        MAX(pv."mrp") AS "maxMrp",
        COALESCE(SUM(pv."stock"), 0) AS "totalStock"
    FROM "ProductVariant" pv
    GROUP BY pv."productId"
) s
WHERE p."id" = s."productId";

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_sku_key" ON "ProductVariant"("sku");

-- CreateIndex
CREATE INDEX "ProductVariant_productId_isActive_idx" ON "ProductVariant"("productId", "isActive");

-- CreateIndex
CREATE INDEX "ProductVariant_productId_form_idx" ON "ProductVariant"("productId", "form");

-- CreateIndex
CREATE INDEX "ProductVariant_price_idx" ON "ProductVariant"("price");

-- CreateIndex
CREATE INDEX "ProductVariant_stock_idx" ON "ProductVariant"("stock");

-- CreateIndex
CREATE INDEX "ProductVariant_expiryDate_idx" ON "ProductVariant"("expiryDate");

-- CreateIndex
CREATE UNIQUE INDEX "CartItem_cartId_variantId_key" ON "CartItem"("cartId", "variantId");

-- CreateIndex
CREATE INDEX "CartItem_variantId_idx" ON "CartItem"("variantId");

-- CreateIndex
CREATE INDEX "OrderItem_variantId_idx" ON "OrderItem"("variantId");

-- Data integrity checks for production safety.
ALTER TABLE "ProductVariant"
ADD CONSTRAINT "ProductVariant_price_lte_mrp_check" CHECK ("price" <= "mrp"),
ADD CONSTRAINT "ProductVariant_stock_non_negative_check" CHECK ("stock" >= 0),
ADD CONSTRAINT "ProductVariant_mfg_before_expiry_check" CHECK ("manufactureDate" IS NULL OR "manufactureDate" <= "expiryDate");

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Recreate foreign key with nullable productId compatibility.
ALTER TABLE "CartItem" DROP CONSTRAINT "CartItem_productId_fkey";

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_variantId_fkey"
FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_variantId_fkey"
FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
