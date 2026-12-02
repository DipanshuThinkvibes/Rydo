-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "InquiryStatus" ADD VALUE 'COMPLETED';
ALTER TYPE "InquiryStatus" ADD VALUE 'FORM_RECEIVED';

-- AlterTable
ALTER TABLE "onboarding_inquiries" ADD COLUMN     "onboarding" JSONB,
ADD COLUMN     "onboarding_at" TIMESTAMPTZ,
ADD COLUMN     "onboarding_expires_at" TIMESTAMPTZ,
ADD COLUMN     "onboarding_sent_at" TIMESTAMPTZ,
ADD COLUMN     "onboarding_token_hash" TEXT,
ADD COLUMN     "organization_id" UUID;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "details" JSONB NOT NULL DEFAULT '{}';

-- CreateIndex
CREATE UNIQUE INDEX "onboarding_inquiries_onboarding_token_hash_key" ON "onboarding_inquiries"("onboarding_token_hash");

