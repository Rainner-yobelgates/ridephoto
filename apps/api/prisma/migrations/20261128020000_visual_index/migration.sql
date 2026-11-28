BEGIN;

-- CreateEnum
CREATE TYPE "EmbeddingStatus" AS ENUM ('PROCESSING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "PhotoEmbedding" (
    "photoId" TEXT NOT NULL,
    "sourceVersion" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vector" vector(512),
    "status" "EmbeddingStatus" NOT NULL,
    "retryAfter" TIMESTAMP(3),
    "attemptId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PhotoEmbedding_pkey" PRIMARY KEY ("photoId")
);

-- CreateIndex
CREATE INDEX "PhotoEmbedding_model_status_idx" ON "PhotoEmbedding"("model", "status");

-- AddForeignKey
ALTER TABLE "PhotoEmbedding" ADD CONSTRAINT "PhotoEmbedding_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $policy$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rideshot_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "PhotoEmbedding" TO rideshot_app;
  END IF;
END
$policy$;

COMMIT;
