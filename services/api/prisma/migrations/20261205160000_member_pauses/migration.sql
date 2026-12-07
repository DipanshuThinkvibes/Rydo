-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "book_paused_at" TIMESTAMPTZ,
ADD COLUMN     "book_paused_until" TIMESTAMPTZ,
ADD COLUMN     "offer_paused_at" TIMESTAMPTZ,
ADD COLUMN     "offer_paused_until" TIMESTAMPTZ,
ADD COLUMN     "pause_reason" TEXT;

