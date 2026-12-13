/*
  Warnings:

  - You are about to drop the column `reviewHeadSha` on the `ReviewRun` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "ReviewRun" DROP COLUMN "reviewHeadSha",
ADD COLUMN     "reviewedHeadSha" TEXT;
