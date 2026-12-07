-- CreateEnum
CREATE TYPE "IssuePriority" AS ENUM ('HIGH', 'NORMAL', 'LOW');

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('SENT', 'PAID', 'CANCELLED');

-- AlterTable
ALTER TABLE "company_issues" ADD COLUMN     "first_answer_at" TIMESTAMPTZ,
ADD COLUMN     "priority" "IssuePriority" NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE "licenses" ADD COLUMN     "reminded_days" INTEGER;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
ADD COLUMN     "plan_name" TEXT,
ADD COLUMN     "seat_price" INTEGER;

-- CreateTable
CREATE TABLE "company_issue_replies" (
    "id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "from_rydo" BOOLEAN NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_issue_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "seats" INTEGER NOT NULL,
    "seat_price" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "due_at" DATE NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'SENT',
    "paid_at" TIMESTAMPTZ,
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "broadcasts" (
    "id" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "org_ids" UUID[],
    "sent_to" INTEGER NOT NULL,
    "sent_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "broadcasts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_issue_replies_issue_id_created_at_idx" ON "company_issue_replies"("issue_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE INDEX "invoices_organization_id_created_at_idx" ON "invoices"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "invoices_status_due_at_idx" ON "invoices"("status", "due_at");

-- CreateIndex
CREATE INDEX "broadcasts_created_at_idx" ON "broadcasts"("created_at");

-- AddForeignKey
ALTER TABLE "company_issue_replies" ADD CONSTRAINT "company_issue_replies_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "company_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

