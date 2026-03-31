-- CreateTable
CREATE TABLE "HealthCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "image" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthCategory_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Product"
ADD COLUMN "conditions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "symptoms" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "benefits" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "healthCategoryId" TEXT,
ADD COLUMN "isDoctorRecommended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "isClinicallyTested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "priorityScore" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "popularityScore" INTEGER NOT NULL DEFAULT 0;

UPDATE "Product"
SET
  "conditions" = COALESCE("conditions", ARRAY[]::TEXT[]),
  "symptoms" = COALESCE("symptoms", ARRAY[]::TEXT[]),
  "benefits" = COALESCE("benefits", ARRAY[]::TEXT[]);

ALTER TABLE "Product"
ALTER COLUMN "conditions" SET NOT NULL,
ALTER COLUMN "symptoms" SET NOT NULL,
ALTER COLUMN "benefits" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "HealthCategory_name_key" ON "HealthCategory"("name");
CREATE UNIQUE INDEX "HealthCategory_slug_key" ON "HealthCategory"("slug");
CREATE INDEX "HealthCategory_name_idx" ON "HealthCategory"("name");
CREATE INDEX "Product_healthCategoryId_priorityScore_popularityScore_idx" ON "Product"("healthCategoryId", "priorityScore", "popularityScore");
CREATE INDEX "Product_isDoctorRecommended_isClinicallyTested_idx" ON "Product"("isDoctorRecommended", "isClinicallyTested");
CREATE INDEX "Product_conditions_idx" ON "Product" USING GIN ("conditions");
CREATE INDEX "Product_symptoms_idx" ON "Product" USING GIN ("symptoms");

-- AddForeignKey
ALTER TABLE "Product"
ADD CONSTRAINT "Product_healthCategoryId_fkey"
FOREIGN KEY ("healthCategoryId") REFERENCES "HealthCategory"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
