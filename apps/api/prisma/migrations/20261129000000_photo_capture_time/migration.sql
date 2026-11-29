ALTER TABLE "Photo" ADD COLUMN "capturedLocal" TIMESTAMP(0);
CREATE INDEX "Photo_batchId_capturedLocal_idx" ON "Photo" ("batchId", "capturedLocal");
