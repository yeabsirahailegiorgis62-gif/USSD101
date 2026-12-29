-- CreateEnum
CREATE TYPE "TransferDestinationType" AS ENUM ('REGISTERED', 'EXTERNAL_DEMO');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SYSTEM_CLEARING';
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'EXTERNAL_CLEARING';

-- AlterTable: Add explicit destination type onto transactions (preserving existing records as REGISTERED)
ALTER TABLE "transactions"
ADD COLUMN "destinationType" "TransferDestinationType" NOT NULL DEFAULT 'REGISTERED';

-- AlterTable: Allow unverified & external demo transfers in pending_transfers while preserving existing rows
ALTER TABLE "pending_transfers"
ADD COLUMN "destinationType" "TransferDestinationType" NOT NULL DEFAULT 'REGISTERED',
ADD COLUMN "recipientAccountNumber" TEXT,
ADD COLUMN "recipientName" TEXT,
ALTER COLUMN "recipientUserId" DROP NOT NULL,
ALTER COLUMN "recipientAccountId" DROP NOT NULL,
ALTER COLUMN "verifiedRecipientName" DROP NOT NULL,
ALTER COLUMN "recipientVerificationStatus" DROP NOT NULL,
ALTER COLUMN "recipientVerifiedAt" DROP NOT NULL;

-- Backfill target account number and recipient name onto historical pending_transfers rows
UPDATE "pending_transfers" pt
SET
  "recipientName" = pt."verifiedRecipientName",
  "recipientAccountNumber" = a."accountNumber"
FROM "accounts" a
WHERE pt."recipientAccountId" = a."id"
  AND (pt."recipientName" IS NULL OR pt."recipientAccountNumber" IS NULL);

