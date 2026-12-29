-- AlterTable
ALTER TABLE "activations" ADD COLUMN     "pinSetupExpiresAt" TIMESTAMP(3),
ADD COLUMN     "pinSetupTokenHash" TEXT;
