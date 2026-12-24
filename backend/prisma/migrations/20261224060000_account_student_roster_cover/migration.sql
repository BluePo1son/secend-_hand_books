-- CreateEnum
CREATE TYPE "ListingCoverSource" AS ENUM ('PLATFORM', 'SELLER');

-- AlterEnum
ALTER TYPE "VerificationMethod" ADD VALUE 'ROSTER';

-- AlterTable
ALTER TABLE "users"
  ADD COLUMN "student_id_hash" CHAR(64),
  ADD COLUMN "student_id_masked" TEXT,
  ADD COLUMN "password_hash" TEXT,
  ADD COLUMN "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "locked_until" TIMESTAMPTZ(3),
  ADD COLUMN "password_changed_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "users_student_id_hash_key" ON "users"("student_id_hash");

-- CreateTable
CREATE TABLE "student_roster_entries" (
    "id" UUID NOT NULL,
    "student_id_hash" CHAR(64) NOT NULL,
    "eligible" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'csv_import',
    "roster_version" TEXT,
    "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_roster_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_roster_entries_student_id_hash_key" ON "student_roster_entries"("student_id_hash");

-- CreateIndex
CREATE INDEX "student_roster_entries_eligible_idx" ON "student_roster_entries"("eligible");

-- AlterTable
ALTER TABLE "listings"
  ADD COLUMN "cover_source" "ListingCoverSource" NOT NULL DEFAULT 'PLATFORM',
  ADD COLUMN "cover_image_key" TEXT,
  ADD COLUMN "image_keys" JSONB NOT NULL DEFAULT '[]';
