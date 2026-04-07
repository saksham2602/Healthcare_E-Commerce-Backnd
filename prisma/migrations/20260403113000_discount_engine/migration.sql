-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FLAT');

-- CreateEnum
CREATE TYPE "DiscountScope" AS ENUM ('PRODUCT', 'VARIANT', 'CATEGORY', 'GLOBAL');

-- CreateTable
CREATE TABLE "Discount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "DiscountType" NOT NULL,
    "value" DECIMAL(10,2) NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "scope" "DiscountScope" NOT NULL,
    "minOrderValue" DECIMAL(10,2),
    "maxDiscountAmount" DECIMAL(10,2),
    "usageLimit" INTEGER,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "createdBy" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Discount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountProduct" (
    "discountId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountProduct_pkey" PRIMARY KEY ("discountId", "productId")
);

-- CreateTable
CREATE TABLE "DiscountVariant" (
    "discountId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountVariant_pkey" PRIMARY KEY ("discountId", "variantId")
);

-- CreateTable
CREATE TABLE "DiscountCategory" (
    "discountId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountCategory_pkey" PRIMARY KEY ("discountId", "categoryId")
);

-- CreateIndex
CREATE INDEX "Discount_isActive_startDate_endDate_idx" ON "Discount"("isActive", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "Discount_scope_isActive_priority_idx" ON "Discount"("scope", "isActive", "priority");

-- CreateIndex
CREATE INDEX "Discount_createdBy_idx" ON "Discount"("createdBy");

-- CreateIndex
CREATE INDEX "Discount_deletedAt_idx" ON "Discount"("deletedAt");

-- CreateIndex
CREATE INDEX "DiscountProduct_productId_discountId_idx" ON "DiscountProduct"("productId", "discountId");

-- CreateIndex
CREATE INDEX "DiscountVariant_variantId_discountId_idx" ON "DiscountVariant"("variantId", "discountId");

-- CreateIndex
CREATE INDEX "DiscountCategory_categoryId_discountId_idx" ON "DiscountCategory"("categoryId", "discountId");

-- AddForeignKey
ALTER TABLE "Discount"
ADD CONSTRAINT "Discount_createdBy_fkey"
FOREIGN KEY ("createdBy") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountProduct"
ADD CONSTRAINT "DiscountProduct_discountId_fkey"
FOREIGN KEY ("discountId") REFERENCES "Discount"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountProduct"
ADD CONSTRAINT "DiscountProduct_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "Product"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountVariant"
ADD CONSTRAINT "DiscountVariant_discountId_fkey"
FOREIGN KEY ("discountId") REFERENCES "Discount"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountVariant"
ADD CONSTRAINT "DiscountVariant_variantId_fkey"
FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountCategory"
ADD CONSTRAINT "DiscountCategory_discountId_fkey"
FOREIGN KEY ("discountId") REFERENCES "Discount"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountCategory"
ADD CONSTRAINT "DiscountCategory_categoryId_fkey"
FOREIGN KEY ("categoryId") REFERENCES "Category"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- Data integrity constraints
ALTER TABLE "Discount"
ADD CONSTRAINT "Discount_value_positive_check" CHECK ("value" > 0),
ADD CONSTRAINT "Discount_percentage_cap_check" CHECK (
  "type" <> 'PERCENTAGE'::"DiscountType" OR "value" <= 100
),
ADD CONSTRAINT "Discount_end_after_start_check" CHECK ("endDate" > "startDate"),
ADD CONSTRAINT "Discount_min_order_non_negative_check" CHECK (
  "minOrderValue" IS NULL OR "minOrderValue" >= 0
),
ADD CONSTRAINT "Discount_max_amount_positive_check" CHECK (
  "maxDiscountAmount" IS NULL OR "maxDiscountAmount" > 0
),
ADD CONSTRAINT "Discount_usage_limit_positive_check" CHECK (
  "usageLimit" IS NULL OR "usageLimit" > 0
),
ADD CONSTRAINT "Discount_usage_count_non_negative_check" CHECK ("usageCount" >= 0),
ADD CONSTRAINT "Discount_usage_count_limit_check" CHECK (
  "usageLimit" IS NULL OR "usageCount" <= "usageLimit"
);
