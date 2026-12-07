-- CreateEnum
CREATE TYPE "CompanyIssueType" AS ENUM ('LICENCE', 'EMPLOYEE_LIMIT', 'SIGN_IN', 'COMPANY_DETAILS', 'APP_PROBLEM', 'OTHER');

-- CreateTable
CREATE TABLE "company_issues" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "raised_by_id" UUID NOT NULL,
    "type" "CompanyIssueType" NOT NULL,
    "description" TEXT NOT NULL,
    "status" "IssueStatus" NOT NULL DEFAULT 'OPEN',
    "owner_id" UUID,
    "resolution" TEXT,
    "resolved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_issues_status_created_at_idx" ON "company_issues"("status", "created_at");

-- CreateIndex
CREATE INDEX "company_issues_organization_id_created_at_idx" ON "company_issues"("organization_id", "created_at");

-- AddForeignKey
ALTER TABLE "company_issues" ADD CONSTRAINT "company_issues_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
