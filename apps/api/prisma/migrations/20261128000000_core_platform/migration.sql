BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('RIDER', 'PHOTOGRAPHER', 'ADMIN');

-- CreateEnum
CREATE TYPE "PhotographerStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LocationKind" AS ENUM ('PROVINCE', 'REGION', 'AREA', 'ZONE', 'SPOT');

-- CreateEnum
CREATE TYPE "LocationStatus" AS ENUM ('CANDIDATE', 'VERIFIED', 'DISABLED');

-- CreateEnum
CREATE TYPE "LocationProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SessionSlot" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING');

-- CreateEnum
CREATE TYPE "SessionCategory" AS ENUM ('SUNMORI', 'SATMORI', 'OTHER');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhotographerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "PhotographerStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PhotographerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "LocationKind" NOT NULL,
    "status" "LocationStatus" NOT NULL DEFAULT 'CANDIDATE',
    "parentId" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "geometry" JSONB,
    "timeZone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    "sourceNote" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationAlias" (
    "locationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "LocationAlias_pkey" PRIMARY KEY ("locationId","name")
);

-- CreateTable
CREATE TABLE "LocationProposal" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "status" "LocationProposalStatus" NOT NULL DEFAULT 'PENDING',
    "authorId" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "locationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficialEvent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "zoneId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficialEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhotoSession" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "slot" "SessionSlot" NOT NULL,
    "category" "SessionCategory" NOT NULL,
    "zoneId" TEXT NOT NULL,
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionParticipation" (
    "sessionId" TEXT NOT NULL,
    "photographerId" TEXT NOT NULL,
    "spotId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionParticipation_pkey" PRIMARY KEY ("sessionId","photographerId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "PhotographerProfile_userId_key" ON "PhotographerProfile"("userId");

-- CreateIndex
CREATE INDEX "PhotographerProfile_createdAt_id_idx" ON "PhotographerProfile"("createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthSession_userId_idx" ON "AuthSession"("userId");

-- CreateIndex
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "AuditLog_targetId_createdAt_idx" ON "AuditLog"("targetId", "createdAt");

-- CreateIndex
CREATE INDEX "Location_status_kind_idx" ON "Location"("status", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Location_parentId_kind_slug_key" ON "Location"("parentId", "kind", "slug");

-- CreateIndex
CREATE INDEX "LocationProposal_authorId_createdAt_idx" ON "LocationProposal"("authorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OfficialEvent_zoneId_date_name_key" ON "OfficialEvent"("zoneId", "date", "name");

-- CreateIndex
CREATE INDEX "PhotoSession_zoneId_date_idx" ON "PhotoSession"("zoneId", "date");

-- CreateIndex
CREATE INDEX "SessionParticipation_photographerId_idx" ON "SessionParticipation"("photographerId");

-- AddForeignKey
ALTER TABLE "PhotographerProfile" ADD CONSTRAINT "PhotographerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Location" ADD CONSTRAINT "Location_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationAlias" ADD CONSTRAINT "LocationAlias_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationProposal" ADD CONSTRAINT "LocationProposal_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationProposal" ADD CONSTRAINT "LocationProposal_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationProposal" ADD CONSTRAINT "LocationProposal_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationProposal" ADD CONSTRAINT "LocationProposal_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialEvent" ADD CONSTRAINT "OfficialEvent_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoSession" ADD CONSTRAINT "PhotoSession_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoSession" ADD CONSTRAINT "PhotoSession_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "OfficialEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionParticipation" ADD CONSTRAINT "SessionParticipation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PhotoSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionParticipation" ADD CONSTRAINT "SessionParticipation_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionParticipation" ADD CONSTRAINT "SessionParticipation_spotId_fkey" FOREIGN KEY ("spotId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Root locations have no parent, so the compound unique index does not cover them.
CREATE UNIQUE INDEX "Location_root_kind_slug_key" ON "Location" ("kind", "slug") WHERE "parentId" IS NULL;

-- Shared sessions and official event sessions occupy separate namespaces.
CREATE UNIQUE INDEX "PhotoSession_ordinary_session_key" ON "PhotoSession" ("zoneId", "date", "slot", "category") WHERE "eventId" IS NULL;
CREATE UNIQUE INDEX "PhotoSession_official_session_key" ON "PhotoSession" ("eventId", "zoneId", "date", "slot", "category") WHERE "eventId" IS NOT NULL;

-- Compose runs migrations as the owner and the application as a separate role.
DO $permissions$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rideshot_app') THEN
    GRANT SELECT, INSERT ON "User", "LocationAlias", "OfficialEvent", "PhotoSession", "AuditLog" TO rideshot_app;
    GRANT SELECT, INSERT, UPDATE ON "PhotographerProfile", "Location", "LocationProposal", "SessionParticipation" TO rideshot_app;
    GRANT SELECT, INSERT, DELETE ON "AuthSession" TO rideshot_app;
  END IF;
END
$permissions$;

COMMIT;
