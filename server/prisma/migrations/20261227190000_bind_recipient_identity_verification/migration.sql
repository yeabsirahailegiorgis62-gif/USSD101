-- CreateEnum
CREATE TYPE "RecipientVerificationStatus" AS ENUM ('VERIFIED_MATCH', 'NAME_MISMATCH', 'MANUAL_UNVERIFIED');

-- AlterTable: Add nullable columns first so existing historical rows can be safely backfilled
ALTER TABLE "pending_transfers"
ADD COLUMN "recipientUserId" TEXT,
ADD COLUMN "verifiedRecipientName" TEXT,
ADD COLUMN "recipientVerificationStatus" "RecipientVerificationStatus",
ADD COLUMN "recipientVerifiedAt" TIMESTAMP(3);

-- Backfill any existing historical pending_transfers rows safely without data loss
UPDATE "pending_transfers" pt
SET
  "recipientUserId" = a."userId",
  "verifiedRecipientName" = u."fullName",
  "recipientVerificationStatus" = CASE
    WHEN pt."status" IN ('CONFIRMED', 'PROCESSING') THEN 'VERIFIED_MATCH'::"RecipientVerificationStatus"
    ELSE 'MANUAL_UNVERIFIED'::"RecipientVerificationStatus"
  END,
  "recipientVerifiedAt" = pt."createdAt"
FROM "accounts" a
JOIN "users" u ON u."id" = a."userId"
WHERE pt."recipientAccountId" = a."id"
  AND pt."recipientUserId" IS NULL;

-- Enforce NOT NULL once historical rows are populated
ALTER TABLE "pending_transfers"
ALTER COLUMN "recipientUserId" SET NOT NULL,
ALTER COLUMN "verifiedRecipientName" SET NOT NULL,
ALTER COLUMN "recipientVerificationStatus" SET NOT NULL,
ALTER COLUMN "recipientVerifiedAt" SET NOT NULL;

-- CreateIndex
CREATE INDEX "pending_transfers_recipientUserId_idx" ON "pending_transfers"("recipientUserId");

-- AddForeignKey
ALTER TABLE "pending_transfers"
ADD CONSTRAINT "pending_transfers_recipientUserId_fkey"
FOREIGN KEY ("recipientUserId") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

