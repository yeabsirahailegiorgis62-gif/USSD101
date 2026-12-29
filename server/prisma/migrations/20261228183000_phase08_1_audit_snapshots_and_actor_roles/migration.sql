-- CreateEnum
CREATE TYPE "AdjustmentActorRole" AS ENUM ('ADMIN', 'CUSTOMER', 'SYSTEM');

-- AlterEnum
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'CUSTOMER_ADJUSTMENT';

-- AlterTable: Immutable sender name snapshot on transactions
ALTER TABLE "transactions"
ADD COLUMN "senderName" TEXT;

-- Reliable backfill strictly from persisted receipt JSONB snapshots (never inventing missing names)
UPDATE "transactions" t
SET "senderName" = r."receiptData"->>'fromOwnerName'
FROM "receipts" r
WHERE r."transactionId" = t."id"
  AND r."receiptData"->>'fromOwnerName' IS NOT NULL
  AND btrim(r."receiptData"->>'fromOwnerName') <> '';

-- AlterTable: Separate adjustment actor roles and keep adminUserId strictly for ADMIN actors
ALTER TABLE "account_adjustments"
DROP CONSTRAINT IF EXISTS "account_adjustments_adminUserId_fkey",
ALTER COLUMN "adminUserId" DROP NOT NULL,
ADD COLUMN "actorRole" "AdjustmentActorRole" NOT NULL DEFAULT 'ADMIN',
ADD COLUMN "actorUserId" TEXT,
ADD COLUMN "actorIdentifier" TEXT;

-- Preserve historical admin adjustments while re-attributing any historical non-admin adjustment rows safely
UPDATE "account_adjustments" a
SET
  "actorUserId" = a."adminUserId",
  "actorIdentifier" = COALESCE(u."email", u."phoneNumber", a."adminUserId"),
  "actorRole" = CASE
    WHEN u."role" = 'ACTIVATION_ADMIN' THEN 'ADMIN'::"AdjustmentActorRole"
    WHEN u."role" = 'SYSTEM_CLEARING' THEN 'SYSTEM'::"AdjustmentActorRole"
    ELSE 'CUSTOMER'::"AdjustmentActorRole"
  END,
  "adminUserId" = CASE
    WHEN u."role" = 'ACTIVATION_ADMIN' THEN a."adminUserId"
    ELSE NULL
  END
FROM "users" u
WHERE a."adminUserId" = u."id";

-- AddForeignKey
ALTER TABLE "account_adjustments"
ADD CONSTRAINT "account_adjustments_adminUserId_fkey"
FOREIGN KEY ("adminUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "account_adjustments"
ADD CONSTRAINT "account_adjustments_actorUserId_fkey"
FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "account_adjustments_actorUserId_idx" ON "account_adjustments"("actorUserId");
CREATE INDEX "account_adjustments_actorRole_idx" ON "account_adjustments"("actorRole");

