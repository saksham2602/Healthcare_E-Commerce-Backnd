-- Return & Refund hardening subsystem

CREATE TYPE "ReturnStatus" AS ENUM (
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'PICKUP_SCHEDULED',
  'IN_TRANSIT',
  'RECEIVED',
  'REFUND_INITIATED',
  'REFUND_COMPLETED'
);

CREATE TYPE "ResolutionType" AS ENUM ('REFUND', 'REPLACEMENT');

CREATE TYPE "ReturnItemCondition" AS ENUM ('DAMAGED', 'UNUSED', 'WRONG_ITEM');

CREATE TYPE "RefundTxStatus" AS ENUM ('INITIATED', 'SUCCESS', 'FAILED');

CREATE TYPE "RefundMethodType" AS ENUM ('ORIGINAL', 'UPI', 'BANK');

CREATE TYPE "SavedRefundMethodType" AS ENUM ('UPI', 'BANK');

CREATE TYPE "ReturnRiskBucket" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

CREATE TABLE "returns" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" "ReturnStatus" NOT NULL DEFAULT 'REQUESTED',
  "reason" TEXT NOT NULL,
  "resolutionType" "ResolutionType" NOT NULL,
  "riskScore" DECIMAL(6,4) NOT NULL DEFAULT 0,
  "riskBucket" "ReturnRiskBucket" NOT NULL DEFAULT 'LOW',
  "isFlagged" BOOLEAN NOT NULL DEFAULT false,
  "refundableAmountMinor" BIGINT NOT NULL DEFAULT 0,
  "refundMethodId" TEXT,
  "pickupTrackingId" TEXT,
  "selfShipTrackingId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "returns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "return_items" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "condition" "ReturnItemCondition" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "return_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "return_items_return_orderitem_unique" UNIQUE ("returnId", "orderItemId")
);

CREATE TABLE "return_evidence" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "fileType" TEXT NOT NULL,
  "fileSize" INTEGER,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "return_evidence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refund_methods" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "SavedRefundMethodType" NOT NULL,
  "upiId" TEXT,
  "accountNumber" TEXT,
  "ifscCode" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isVerified" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "refund_methods_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refund_transactions" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "status" "RefundTxStatus" NOT NULL DEFAULT 'INITIATED',
  "gatewayReferenceId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "refundMethodType" "RefundMethodType" NOT NULL,
  "refundMethodId" TEXT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "nextRetryAt" TIMESTAMP(3),
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "refund_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refund_transactions_return_unique" UNIQUE ("returnId"),
  CONSTRAINT "refund_transactions_idempotency_unique" UNIQUE ("idempotencyKey")
);

CREATE TABLE "audit_logs" (
  "id" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "performedBy" TEXT NOT NULL,
  "metadata" JSONB,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_risk_profile" (
  "userId" TEXT NOT NULL,
  "totalReturns" INTEGER NOT NULL DEFAULT 0,
  "returnRate" DECIMAL(6,4) NOT NULL DEFAULT 0,
  "fraudFlags" INTEGER NOT NULL DEFAULT 0,
  "lastReturnDate" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_risk_profile_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "return_status_history" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "fromStatus" "ReturnStatus",
  "toStatus" "ReturnStatus" NOT NULL,
  "note" TEXT,
  "actor" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "return_status_history_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "idempotency_requests" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "actor" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "response" JSONB NOT NULL,
  "statusCode" INTEGER NOT NULL DEFAULT 200,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "idempotency_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "idempotency_requests_unique" UNIQUE ("key", "actor", "route")
);

CREATE INDEX "returns_user_created_idx" ON "returns" ("userId", "createdAt");
CREATE INDEX "returns_order_created_idx" ON "returns" ("orderId", "createdAt");
CREATE INDEX "returns_status_created_idx" ON "returns" ("status", "createdAt");
CREATE INDEX "returns_risk_created_idx" ON "returns" ("riskBucket", "createdAt");

CREATE INDEX "return_items_order_item_idx" ON "return_items" ("orderItemId");
CREATE INDEX "return_evidence_return_uploaded_idx" ON "return_evidence" ("returnId", "uploadedAt");

CREATE INDEX "refund_methods_user_created_idx" ON "refund_methods" ("userId", "createdAt");
CREATE INDEX "refund_methods_user_default_idx" ON "refund_methods" ("userId", "isDefault");
CREATE UNIQUE INDEX "refund_methods_user_default_unique" ON "refund_methods" ("userId") WHERE "isDefault" = true;

CREATE INDEX "refund_transactions_payment_created_idx" ON "refund_transactions" ("paymentId", "createdAt");
CREATE INDEX "refund_transactions_status_retry_idx" ON "refund_transactions" ("status", "nextRetryAt");

CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" ("entityType", "entityId", "timestamp");
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" ("performedBy", "timestamp");

CREATE INDEX "return_status_history_return_created_idx" ON "return_status_history" ("returnId", "createdAt");
CREATE INDEX "idempotency_requests_expires_idx" ON "idempotency_requests" ("expiresAt");

ALTER TABLE "returns"
  ADD CONSTRAINT "returns_order_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "returns"
  ADD CONSTRAINT "returns_user_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "returns"
  ADD CONSTRAINT "returns_refund_method_fkey"
  FOREIGN KEY ("refundMethodId") REFERENCES "refund_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "return_items"
  ADD CONSTRAINT "return_items_return_fkey"
  FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "return_items"
  ADD CONSTRAINT "return_items_order_item_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "return_evidence"
  ADD CONSTRAINT "return_evidence_return_fkey"
  FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "refund_methods"
  ADD CONSTRAINT "refund_methods_user_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "refund_transactions"
  ADD CONSTRAINT "refund_transactions_return_fkey"
  FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "refund_transactions"
  ADD CONSTRAINT "refund_transactions_payment_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "refund_transactions"
  ADD CONSTRAINT "refund_transactions_refund_method_fkey"
  FOREIGN KEY ("refundMethodId") REFERENCES "refund_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "user_risk_profile"
  ADD CONSTRAINT "user_risk_profile_user_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "return_status_history"
  ADD CONSTRAINT "return_status_history_return_fkey"
  FOREIGN KEY ("returnId") REFERENCES "returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
