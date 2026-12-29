-- CreateEnum
CREATE TYPE "UssdSessionStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "ussd_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ussdCode" TEXT NOT NULL,
    "currentStateId" TEXT NOT NULL,
    "history" JSONB NOT NULL DEFAULT '[]',
    "draftData" JSONB NOT NULL DEFAULT '{}',
    "isPinVerified" BOOLEAN NOT NULL DEFAULT false,
    "status" "UssdSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ussd_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ussd_sessions_userId_status_idx" ON "ussd_sessions"("userId", "status");

-- CreateIndex
CREATE INDEX "ussd_sessions_expiresAt_idx" ON "ussd_sessions"("expiresAt");

-- AddForeignKey
ALTER TABLE "ussd_sessions" ADD CONSTRAINT "ussd_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
