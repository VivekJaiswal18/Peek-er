/*
  Warnings:

  - A unique constraint covering the columns `[reviewRunId,fingerprint]` on the table `ReviewComment` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `fingerprint` to the `ReviewComment` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "ReviewComment" ADD COLUMN     "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "fingerprint" TEXT NOT NULL,
ADD COLUMN     "lastAttempt" TIMESTAMP(3),
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "postedAt" TIMESTAMP(3),
ADD COLUMN     "processingExpireAt" TIMESTAMP(3),
ADD COLUMN     "processingWorkerId" TEXT;

-- CreateTable
CREATE TABLE "ReviewDispatch" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attemptCount" INTEGER DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReviewDispatch_dedupeKey_key" ON "ReviewDispatch"("dedupeKey");

-- CreateIndex
CREATE INDEX "ReviewDispatch_status_availableAt_idx" ON "ReviewDispatch"("status", "availableAt");

-- CreateIndex
CREATE INDEX "ReviewComment_status_processingExpireAt_idx" ON "ReviewComment"("status", "processingExpireAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewComment_reviewRunId_fingerprint_key" ON "ReviewComment"("reviewRunId", "fingerprint");
