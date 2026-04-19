DO $$
BEGIN
    ALTER TYPE "TransactionStatus" ADD VALUE 'SETTLED';
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

ALTER TABLE "Transaction"
    ADD COLUMN IF NOT EXISTS "provider" TEXT DEFAULT 'INTERSWITCH',
    ADD COLUMN IF NOT EXISTS "providerReference" TEXT,
    ADD COLUMN IF NOT EXISTS "providerStatus" TEXT,
    ADD COLUMN IF NOT EXISTS "flutterwaveId" TEXT,
    ADD COLUMN IF NOT EXISTS "resolvedAcctName" TEXT,
    ADD COLUMN IF NOT EXISTS "feeCharged" DECIMAL(18,2);

CREATE TABLE IF NOT EXISTS "FailedTransfer" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT,
    "userId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'FLUTTERWAVE',
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FailedTransfer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "FailedTransfer_userId_createdAt_idx" ON "FailedTransfer"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "FailedTransfer_reference_idx" ON "FailedTransfer"("reference");

DO $$
BEGIN
    ALTER TABLE "FailedTransfer"
        ADD CONSTRAINT "FailedTransfer_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;
