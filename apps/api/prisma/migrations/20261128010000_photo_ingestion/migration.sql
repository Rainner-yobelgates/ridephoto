BEGIN;

-- CreateEnum
CREATE TYPE "DriveConnectionStatus" AS ENUM ('CONNECTED', 'RECONNECT_REQUIRED');

-- CreateEnum
CREATE TYPE "BatchIndexStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "PhotographerProfile" ADD COLUMN     "driveRevision" TEXT NOT NULL DEFAULT gen_random_uuid()::text;

-- CreateTable
CREATE TABLE "DriveConnection" (
    "photographerId" TEXT NOT NULL,
    "tokenCiphertext" TEXT NOT NULL,
    "status" "DriveConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "generation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriveConnection_pkey" PRIMARY KEY ("photographerId")
);

-- CreateTable
CREATE TABLE "Batch" (
    "id" TEXT NOT NULL,
    "photographerId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "driveGeneration" TEXT NOT NULL,
    "priceIdr" INTEGER NOT NULL,
    "license" TEXT NOT NULL,
    "rightsConfirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "indexStatus" "BatchIndexStatus" NOT NULL DEFAULT 'QUEUED',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "runId" TEXT NOT NULL,
    "processingAttempt" TEXT,
    "errorCode" TEXT,
    "indexedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Photo" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "previewKey" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "seenRunId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Photo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Batch_photographerId_createdAt_idx" ON "Batch"("photographerId", "createdAt");

-- CreateIndex
CREATE INDEX "Batch_indexStatus_updatedAt_idx" ON "Batch"("indexStatus", "updatedAt");

-- CreateIndex
CREATE INDEX "Batch_sessionId_published_idx" ON "Batch"("sessionId", "published");

-- CreateIndex
CREATE UNIQUE INDEX "Batch_photographerId_sessionId_folderId_key" ON "Batch"("photographerId", "sessionId", "folderId");

-- CreateIndex
CREATE INDEX "Photo_batchId_active_id_idx" ON "Photo"("batchId", "active", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Photo_batchId_sourceId_key" ON "Photo"("batchId", "sourceId");

-- AddForeignKey
ALTER TABLE "DriveConnection" ADD CONSTRAINT "DriveConnection_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_sessionId_photographerId_fkey" FOREIGN KEY ("sessionId", "photographerId") REFERENCES "SessionParticipation"("sessionId", "photographerId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Batch" ADD CONSTRAINT "Batch_positive_price" CHECK ("priceIdr" > 0);
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_positive_size" CHECK ("width" > 0 AND "height" > 0);

DO $permissions$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rideshot_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "DriveConnection" TO rideshot_app;
    GRANT SELECT, INSERT, UPDATE ON "Batch", "Photo" TO rideshot_app;
  END IF;
END
$permissions$;

COMMIT;
