-- CreateTable
CREATE TABLE "return_policy" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "returnsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "returnWindowDays" INTEGER NOT NULL DEFAULT 7,
    "savePaymentDetails" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_policy_pkey" PRIMARY KEY ("id")
);

-- Seed default row
INSERT INTO "return_policy" ("id", "returnsEnabled", "returnWindowDays", "savePaymentDetails", "updatedAt")
VALUES ('default', true, 7, true, NOW())
ON CONFLICT ("id") DO NOTHING;
