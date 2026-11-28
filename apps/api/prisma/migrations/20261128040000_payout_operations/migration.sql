BEGIN;

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('REQUESTED', 'PAID', 'REJECTED');

-- CreateTable
CREATE TABLE "PayoutRequest" (
    "id" TEXT NOT NULL,
    "photographerId" TEXT NOT NULL,
    "amountIdr" INTEGER NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "externalReference" TEXT,
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayoutRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayoutRequest_externalReference_key" ON "PayoutRequest"("externalReference");

-- CreateIndex
CREATE INDEX "PayoutRequest_photographerId_status_idx" ON "PayoutRequest"("photographerId", "status");

-- CreateIndex
CREATE INDEX "PayoutRequest_status_createdAt_idx" ON "PayoutRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "PayoutRequest" ADD CONSTRAINT "PayoutRequest_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutRequest" ADD CONSTRAINT "PayoutRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayoutRequest" ADD CONSTRAINT "PayoutRequest_amount" CHECK ("amountIdr" > 0);
ALTER TABLE "PayoutRequest" ADD CONSTRAINT "PayoutRequest_review_consistency" CHECK (
  ("status" = 'REQUESTED' AND "reviewerId" IS NULL AND "reviewedAt" IS NULL AND "externalReference" IS NULL)
  OR ("status" = 'PAID' AND "reviewerId" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "externalReference" IS NOT NULL)
  OR ("status" = 'REJECTED' AND "reviewerId" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "externalReference" IS NULL)
);
DO $permissions$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='rideshot_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "PayoutRequest" TO rideshot_app;
  END IF;
END
$permissions$;

COMMIT;
