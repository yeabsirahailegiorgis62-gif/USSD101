-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "PendingTransferStatus" AS ENUM ('PENDING', 'PROCESSING', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'FAILED');

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "messageType" TEXT NOT NULL DEFAULT 'TRANSFER_NOTIFICATION',
ADD COLUMN     "transactionId" TEXT,
ALTER COLUMN "sender" SET DEFAULT 'CBE DEMO';

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'ETB',
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "recipientUserId" TEXT,
ADD COLUMN     "senderUserId" TEXT,
ADD COLUMN     "totalDebit" DECIMAL(18,2) NOT NULL DEFAULT 0.00,
ALTER COLUMN "status" SET DEFAULT 'SUCCESS';

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "entryType" "LedgerEntryType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "receiptReference" TEXT NOT NULL,
    "receiptData" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_transfers" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ussdSessionId" TEXT,
    "sourceAccountId" TEXT NOT NULL,
    "recipientAccountId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "serviceCharge" DECIMAL(18,2) NOT NULL DEFAULT 0.00,
    "vat" DECIMAL(18,2) NOT NULL DEFAULT 0.00,
    "totalDebit" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "PendingTransferStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "transactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pending_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ledger_entries_transactionId_idx" ON "ledger_entries"("transactionId");

-- CreateIndex
CREATE INDEX "ledger_entries_accountId_createdAt_idx" ON "ledger_entries"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_transactionId_key" ON "receipts"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_receiptReference_key" ON "receipts"("receiptReference");

-- CreateIndex
CREATE UNIQUE INDEX "pending_transfers_idempotencyKey_key" ON "pending_transfers"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "pending_transfers_transactionId_key" ON "pending_transfers"("transactionId");

-- CreateIndex
CREATE INDEX "pending_transfers_userId_status_idx" ON "pending_transfers"("userId", "status");

-- CreateIndex
CREATE INDEX "pending_transfers_ussdSessionId_idx" ON "pending_transfers"("ussdSessionId");

-- CreateIndex
CREATE INDEX "messages_transactionId_idx" ON "messages"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_idempotencyKey_key" ON "transactions"("idempotencyKey");

-- CreateIndex
CREATE INDEX "transactions_senderUserId_idx" ON "transactions"("senderUserId");

-- CreateIndex
CREATE INDEX "transactions_recipientUserId_idx" ON "transactions"("recipientUserId");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_transfers" ADD CONSTRAINT "pending_transfers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_transfers" ADD CONSTRAINT "pending_transfers_ussdSessionId_fkey" FOREIGN KEY ("ussdSessionId") REFERENCES "ussd_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_transfers" ADD CONSTRAINT "pending_transfers_sourceAccountId_fkey" FOREIGN KEY ("sourceAccountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_transfers" ADD CONSTRAINT "pending_transfers_recipientAccountId_fkey" FOREIGN KEY ("recipientAccountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_transfers" ADD CONSTRAINT "pending_transfers_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

