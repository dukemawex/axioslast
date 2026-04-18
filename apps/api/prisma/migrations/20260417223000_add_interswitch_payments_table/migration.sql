-- CreateEnum
CREATE TYPE "InterswitchFundingStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'UNVERIFIED');

-- CreateTable
CREATE TABLE "InterswitchPayment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "txnRef" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'interswitch',
    "amountMajor" DECIMAL(18,2) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "status" "InterswitchFundingStatus" NOT NULL DEFAULT 'PENDING',
    "providerResponseCode" TEXT,
    "providerResponseDescription" TEXT,
    "merchantReference" TEXT,
    "paymentReference" TEXT,
    "retrievalReferenceNumber" TEXT,
    "rawInitPayload" JSONB,
    "rawVerifyPayload" JSONB,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterswitchPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InterswitchPayment_txnRef_key" ON "InterswitchPayment"("txnRef");

-- CreateIndex
CREATE INDEX "InterswitchPayment_userId_status_idx" ON "InterswitchPayment"("userId", "status");

-- CreateIndex
CREATE INDEX "InterswitchPayment_txnRef_idx" ON "InterswitchPayment"("txnRef");

-- AddForeignKey
ALTER TABLE "InterswitchPayment" ADD CONSTRAINT "InterswitchPayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
