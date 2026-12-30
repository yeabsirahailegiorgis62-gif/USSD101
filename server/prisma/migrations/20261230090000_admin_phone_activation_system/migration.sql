-- DropForeignKey
ALTER TABLE "access_requests" DROP CONSTRAINT IF EXISTS "access_requests_userId_fkey";

-- DropTable
DROP TABLE IF EXISTS "access_requests";

-- DropEnum
DROP TYPE IF EXISTS "AccessRequestStatus";

-- AlterTable
ALTER TABLE "activations"
ADD COLUMN "phoneNumber" TEXT,
ADD COLUMN "intendedFullName" TEXT;

-- Backfill existing activation phone numbers from linked users when available
UPDATE "activations" a
SET "phoneNumber" = u."phoneNumber"
FROM "users" u
WHERE a."userId" = u."id"
  AND a."phoneNumber" IS NULL;

-- CreateIndex
CREATE INDEX "activations_phoneNumber_status_idx" ON "activations"("phoneNumber", "status");

