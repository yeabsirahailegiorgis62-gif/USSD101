-- DropIndex
DROP INDEX IF EXISTS "activations_phoneNumber_status_idx";

-- AlterTable
ALTER TABLE "activations"
DROP COLUMN IF EXISTS "phoneNumber",
DROP COLUMN IF EXISTS "intendedFullName";

