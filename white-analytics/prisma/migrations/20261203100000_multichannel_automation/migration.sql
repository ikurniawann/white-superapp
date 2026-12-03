-- CreateEnum
CREATE TYPE "AdPlatform" AS ENUM ('META', 'GOOGLE', 'TIKTOK', 'SHOPEE');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('DRAFT', 'FINAL');

-- CreateEnum
CREATE TYPE "InsightCadence" AS ENUM ('OFF', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "AuditFindingStatus" AS ENUM ('OPEN', 'ACCEPTED', 'DISMISSED', 'DONE');

-- AlterEnum
ALTER TYPE "CampaignDraftStatus" ADD VALUE 'APPROVED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ConnectionProvider" ADD VALUE 'GOOGLE_ADS';
ALTER TYPE "ConnectionProvider" ADD VALUE 'TIKTOK_ADS';
ALTER TYPE "ConnectionProvider" ADD VALUE 'SHOPEE';
ALTER TYPE "ConnectionProvider" ADD VALUE 'TIKTOK';

-- DropIndex
DROP INDEX "AdAccount_clientId_externalId_key";

-- AlterTable
ALTER TABLE "AdAccount" ADD COLUMN     "platform" "AdPlatform" NOT NULL DEFAULT 'META';

-- AlterTable
ALTER TABLE "AdAlert" ADD COLUMN     "assigneeId" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "platform" "AdPlatform" NOT NULL DEFAULT 'META',
ADD COLUMN     "resolvedById" TEXT,
ADD COLUMN     "status" "AlertStatus" NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "CampaignDraft" ADD COLUMN     "adCampaignId" TEXT,
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "budgetPlan" JSONB,
ADD COLUMN     "platform" "AdPlatform" NOT NULL DEFAULT 'META',
ADD COLUMN     "templateId" TEXT,
ADD COLUMN     "variants" JSONB;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "adNamingPattern" TEXT,
ADD COLUMN     "autoInsight" "InsightCadence" NOT NULL DEFAULT 'WEEKLY';

-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "editedById" TEXT,
ADD COLUMN     "finalizedAt" TIMESTAMP(3),
ADD COLUMN     "finalizedById" TEXT,
ADD COLUMN     "insightId" TEXT,
ADD COLUMN     "sections" JSONB,
ADD COLUMN     "snapshot" JSONB,
ADD COLUMN     "status" "ReportStatus" NOT NULL DEFAULT 'DRAFT';

-- CreateTable
CREATE TABLE "AdAudit" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "platform" "AdPlatform",
    "score" INTEGER NOT NULL,
    "summary" TEXT,
    "model" TEXT,
    "trigger" TEXT NOT NULL DEFAULT 'DAILY',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdAuditFinding" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL DEFAULT 'META',
    "rule" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL DEFAULT '',
    "entityName" TEXT NOT NULL DEFAULT '',
    "metric" TEXT NOT NULL DEFAULT '',
    "current" DOUBLE PRECISION,
    "expected" DOUBLE PRECISION,
    "estSaving" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "message" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "status" "AuditFindingStatus" NOT NULL DEFAULT 'OPEN',
    "assigneeId" TEXT,
    "note" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdAuditFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignTemplate" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL DEFAULT 'META',
    "payload" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdAudit_clientId_createdAt_idx" ON "AdAudit"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "AdAuditFinding_auditId_idx" ON "AdAuditFinding"("auditId");

-- CreateIndex
CREATE INDEX "AdAuditFinding_clientId_fingerprint_idx" ON "AdAuditFinding"("clientId", "fingerprint");

-- CreateIndex
CREATE INDEX "CampaignTemplate_clientId_idx" ON "CampaignTemplate"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "AdAccount_clientId_platform_externalId_key" ON "AdAccount"("clientId", "platform", "externalId");

-- AddForeignKey
ALTER TABLE "AdAudit" ADD CONSTRAINT "AdAudit_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdAuditFinding" ADD CONSTRAINT "AdAuditFinding_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "AdAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignTemplate" ADD CONSTRAINT "CampaignTemplate_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: laporan yang sudah ada dianggap final; alert yang sudah ditutup = RESOLVED.
UPDATE "Report" SET "status" = 'FINAL';
UPDATE "AdAlert" SET "status" = 'RESOLVED' WHERE "resolvedAt" IS NOT NULL;
