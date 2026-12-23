-- CreateEnum
CREATE TYPE "ReasonCode" AS ENUM ('FALSE_INFO', 'PROHIBITED_BOOK', 'FRAUD', 'HARASSMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportTargetType" AS ENUM ('LISTING', 'USER', 'MESSAGE');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'PASSED', 'FLAGGED');

-- CreateEnum
CREATE TYPE "ContentScanTaskStatus" AS ENUM ('PENDING', 'DONE');

-- CreateEnum
CREATE TYPE "EnforcementCaseType" AS ENUM ('FORCE_DELIST', 'PERMANENT_REMOVE');

-- CreateEnum
CREATE TYPE "EnforcementCaseStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "RestorationStatus" AS ENUM ('ON_SALE', 'FORCE_DELISTED');

-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "target_type" "ReportTargetType" NOT NULL,
    "target_id" TEXT NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reason_code" "ReasonCode" NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "scan_status" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "handled_by_admin_id" UUID,
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handled_at" TIMESTAMPTZ(3),

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_scan_tasks" (
    "id" BIGSERIAL NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "status" "ContentScanTaskStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "content_scan_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enforcement_cases" (
    "id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,
    "case_type" "EnforcementCaseType" NOT NULL,
    "status" "EnforcementCaseStatus" NOT NULL DEFAULT 'ACTIVE',
    "reason_code" "ReasonCode" NOT NULL,
    "reason_detail" TEXT NOT NULL,
    "rule_basis" TEXT NOT NULL,
    "evidence_refs" JSONB NOT NULL DEFAULT '[]',
    "previous_listing_status" "ListingStatus" NOT NULL,
    "created_by_admin_id" UUID NOT NULL,
    "revoked_by_admin_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "restoration_status" "RestorationStatus",

    CONSTRAINT "enforcement_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appeals" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "appellant_user_id" UUID NOT NULL,
    "statement" TEXT NOT NULL,
    "evidence_refs" JSONB NOT NULL DEFAULT '[]',
    "status" "AppealStatus" NOT NULL DEFAULT 'SUBMITTED',
    "scan_status" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "decision_note" TEXT,
    "resulting_status" "RestorationStatus",
    "reviewed_by_admin_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "appeals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reports_status_created_at_id_idx" ON "reports"("status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "reports_reporter_id_created_at_id_idx" ON "reports"("reporter_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "reports_target_type_target_id_idx" ON "reports"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "content_scan_tasks_status_next_attempt_at_id_idx" ON "content_scan_tasks"("status", "next_attempt_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "content_scan_tasks_target_type_target_id_key" ON "content_scan_tasks"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "enforcement_cases_listing_id_created_at_id_idx" ON "enforcement_cases"("listing_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "enforcement_cases_status_created_at_id_idx" ON "enforcement_cases"("status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "appeals_status_created_at_id_idx" ON "appeals"("status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "appeals_appellant_user_id_created_at_id_idx" ON "appeals"("appellant_user_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "appeals_case_id_created_at_idx" ON "appeals"("case_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_handled_by_admin_id_fkey" FOREIGN KEY ("handled_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enforcement_cases" ADD CONSTRAINT "enforcement_cases_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enforcement_cases" ADD CONSTRAINT "enforcement_cases_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enforcement_cases" ADD CONSTRAINT "enforcement_cases_revoked_by_admin_id_fkey" FOREIGN KEY ("revoked_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "enforcement_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_appellant_user_id_fkey" FOREIGN KEY ("appellant_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_reviewed_by_admin_id_fkey" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- M4B domain checks / partial unique indexes
ALTER TABLE "reports"
    ADD CONSTRAINT "reports_detail_length_check"
        CHECK (char_length("detail") <= 500 AND char_length("target_id") BETWEEN 1 AND 64),
    ADD CONSTRAINT "reports_resolution_consistency_check"
        CHECK (
            ("status" IN ('OPEN', 'IN_REVIEW') AND "handled_at" IS NULL AND "handled_by_admin_id" IS NULL AND "resolution_note" IS NULL)
            OR
            ("status" IN ('RESOLVED', 'DISMISSED') AND "handled_at" IS NOT NULL AND "handled_by_admin_id" IS NOT NULL AND "resolution_note" IS NOT NULL)
        );

CREATE UNIQUE INDEX "reports_one_open_per_reporter_target"
    ON "reports" ("reporter_id", "target_type", "target_id")
    WHERE "status" IN ('OPEN', 'IN_REVIEW');

ALTER TABLE "content_scan_tasks"
    ADD CONSTRAINT "content_scan_tasks_target_check"
        CHECK ("target_type" IN ('REPORT', 'APPEAL') AND "attempts" >= 0);

ALTER TABLE "enforcement_cases"
    ADD CONSTRAINT "enforcement_cases_text_check"
        CHECK (
            char_length("reason_detail") BETWEEN 1 AND 1000
            AND char_length("rule_basis") BETWEEN 1 AND 500
            AND jsonb_typeof("evidence_refs") = 'array'
            AND jsonb_array_length("evidence_refs") <= 10
        ),
    ADD CONSTRAINT "enforcement_cases_lifecycle_check"
        CHECK (
            ("status" = 'ACTIVE' AND "revoked_at" IS NULL AND "revoked_by_admin_id" IS NULL AND "restoration_status" IS NULL)
            OR
            ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL AND "revoked_by_admin_id" IS NOT NULL AND "restoration_status" IS NOT NULL)
        );

ALTER TABLE "appeals"
    ADD CONSTRAINT "appeals_text_check"
        CHECK (
            char_length("statement") BETWEEN 1 AND 2000
            AND jsonb_typeof("evidence_refs") = 'array'
            AND jsonb_array_length("evidence_refs") <= 10
        ),
    ADD CONSTRAINT "appeals_lifecycle_check"
        CHECK (
            ("status" IN ('SUBMITTED', 'UNDER_REVIEW') AND "decided_at" IS NULL AND "reviewed_by_admin_id" IS NULL AND "decision_note" IS NULL AND "resulting_status" IS NULL)
            OR
            ("status" = 'ACCEPTED' AND "decided_at" IS NOT NULL AND "reviewed_by_admin_id" IS NOT NULL AND "decision_note" IS NOT NULL AND "resulting_status" IS NOT NULL)
            OR
            ("status" = 'REJECTED' AND "decided_at" IS NOT NULL AND "reviewed_by_admin_id" IS NOT NULL AND "decision_note" IS NOT NULL AND "resulting_status" IS NULL)
        );

CREATE UNIQUE INDEX "appeals_one_pending_per_case"
    ON "appeals" ("case_id")
    WHERE "status" IN ('SUBMITTED', 'UNDER_REVIEW');
