BEGIN;
ALTER TABLE "Batch" ADD COLUMN "embeddingPending" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Batch_pending_embeddings" ON "Batch"(id) WHERE "embeddingPending" AND published;
CREATE INDEX "Photo_previewKey_idx" ON "Photo"("previewKey");
COMMIT;
