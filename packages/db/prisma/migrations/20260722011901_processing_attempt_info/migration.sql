-- AlterTable
ALTER TABLE "ReviewRun" ADD COLUMN     "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastAttempt" TIMESTAMP(3),
ADD COLUMN     "processingExpireAt" TIMESTAMP(3),
ADD COLUMN     "processingWorkerId" TEXT;
