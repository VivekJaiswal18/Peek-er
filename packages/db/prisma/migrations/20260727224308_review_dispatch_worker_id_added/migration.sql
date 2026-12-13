-- AlterTable
ALTER TABLE "ReviewDispatch" ADD COLUMN     "publishingExpireAt" TIMESTAMP(3),
ADD COLUMN     "publishingWorkerId" TEXT;
