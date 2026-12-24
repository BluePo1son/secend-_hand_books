-- DropForeignKey
ALTER TABLE "appeals" DROP CONSTRAINT "appeals_reviewed_by_admin_id_fkey";

-- DropForeignKey
ALTER TABLE "enforcement_cases" DROP CONSTRAINT "enforcement_cases_revoked_by_admin_id_fkey";

-- DropForeignKey
ALTER TABLE "reports" DROP CONSTRAINT "reports_handled_by_admin_id_fkey";

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_handled_by_admin_id_fkey" FOREIGN KEY ("handled_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enforcement_cases" ADD CONSTRAINT "enforcement_cases_revoked_by_admin_id_fkey" FOREIGN KEY ("revoked_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_reviewed_by_admin_id_fkey" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
