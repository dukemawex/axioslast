-- AlterEnum
ALTER TYPE "InterswitchFundingStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- AlterTable
ALTER TABLE "InterswitchPayment"
  ADD COLUMN "customerName" TEXT,
  ADD COLUMN "providerResponseMessage" TEXT,
  ADD COLUMN "rawCheckoutCallback" JSONB,
  ADD COLUMN "rawVerifyResponse" JSONB;

-- Rename old verification payload column to preserve historical data continuity
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'InterswitchPayment' AND column_name = 'rawVerifyPayload'
  ) THEN
    EXECUTE 'UPDATE "InterswitchPayment" SET "rawVerifyResponse" = "rawVerifyPayload" WHERE "rawVerifyResponse" IS NULL';
    EXECUTE 'ALTER TABLE "InterswitchPayment" DROP COLUMN "rawVerifyPayload"';
  END IF;
END $$;
