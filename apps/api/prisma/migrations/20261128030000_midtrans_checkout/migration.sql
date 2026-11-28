BEGIN;

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('PENDING', 'PAID', 'EXPIRED', 'REFUNDED', 'REVIEW');

-- CreateEnum
CREATE TYPE "LedgerKind" AS ENUM ('SALE', 'REVERSAL');

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "totalIdr" INTEGER NOT NULL,
    "gatewayTransaction" TEXT,
    "qrUrl" TEXT,
    "lastGatewayCheckAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "photoId" TEXT NOT NULL,
    "photographerId" TEXT NOT NULL,
    "photographerName" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceVersion" TEXT NOT NULL,
    "driveGeneration" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "priceIdr" INTEGER NOT NULL,
    "commissionIdr" INTEGER NOT NULL,
    "license" TEXT NOT NULL,

    CONSTRAINT "PurchaseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" "LedgerKind" NOT NULL,
    "grossIdr" INTEGER NOT NULL,
    "commissionIdr" INTEGER NOT NULL,
    "netIdr" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_gatewayTransaction_key" ON "PurchaseOrder"("gatewayTransaction");

-- CreateIndex
CREATE INDEX "PurchaseOrder_buyerId_createdAt_idx" ON "PurchaseOrder"("buyerId", "createdAt");

-- CreateIndex
CREATE INDEX "PurchaseOrder_status_createdAt_idx" ON "PurchaseOrder"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_buyerId_idempotencyKey_key" ON "PurchaseOrder"("buyerId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PurchaseItem_photoId_idx" ON "PurchaseItem"("photoId");

-- CreateIndex
CREATE INDEX "PurchaseItem_photographerId_idx" ON "PurchaseItem"("photographerId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseItem_orderId_photoId_key" ON "PurchaseItem"("orderId", "photoId");

-- CreateIndex
CREATE INDEX "LedgerEntry_createdAt_idx" ON "LedgerEntry"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_itemId_kind_key" ON "LedgerEntry"("itemId", "kind");

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PurchaseItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_positive_total" CHECK ("totalIdr" > 0);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_valid_price" CHECK ("priceIdr" > 0 AND "commissionIdr" >= 0 AND "commissionIdr" <= "priceIdr");
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_amounts" CHECK (
  "grossIdr" = "commissionIdr" + "netIdr" AND
  CASE WHEN "kind" = 'SALE' THEN "grossIdr" > 0 AND "commissionIdr" >= 0 AND "netIdr" >= 0
    ELSE "grossIdr" < 0 AND "commissionIdr" <= 0 AND "netIdr" <= 0 END
);
DO $permissions$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rideshot_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "PurchaseOrder" TO rideshot_app;
    GRANT SELECT, INSERT ON "PurchaseItem", "LedgerEntry" TO rideshot_app;
  END IF;
END
$permissions$;

COMMIT;
