-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'OPERATOR');

-- CreateEnum
CREATE TYPE "VerificationMethod" AS ENUM ('FAKE', 'INVITE', 'MANUAL');

-- CreateEnum
CREATE TYPE "ListingCategory" AS ENUM ('TEXTBOOK', 'EXAM_PREP', 'LITERATURE', 'REFERENCE');

-- CreateEnum
CREATE TYPE "BookCondition" AS ENUM ('BRAND_NEW', 'LIKE_NEW_90', 'LIKE_NEW_80', 'GOOD_70', 'FAIR_60_OR_BELOW');

-- CreateEnum
CREATE TYPE "ListingStatus" AS ENUM ('ON_SALE', 'RESERVATION_PENDING', 'RESERVED', 'SOLD', 'DELISTED', 'FORCE_DELISTED', 'REMOVED');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'OPERATOR',
    "disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campus_verifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "method" "VerificationMethod" NOT NULL,
    "status" "CampusVerificationStatus" NOT NULL,
    "statement" TEXT,
    "provider_ref_hash" TEXT,
    "decision_reason" TEXT,
    "reviewed_by_admin_id" UUID,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(3),

    CONSTRAINT "campus_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invite_codes" (
    "id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "batch_label" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "max_uses" INTEGER NOT NULL,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_by_admin_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invite_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invite_redemptions" (
    "id" UUID NOT NULL,
    "invite_code_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "redeemed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invite_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "listings" (
    "id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "category" "ListingCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "title_search" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "original_price_cents" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "condition_level" "BookCondition" NOT NULL,
    "condition_note" TEXT NOT NULL,
    "status" "ListingStatus" NOT NULL DEFAULT 'ON_SALE',
    "first_published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by_admin_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "metadata" JSONB,
    "request_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_username_key" ON "admin_users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_token_hash_key" ON "admin_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "admin_sessions_admin_user_id_idx" ON "admin_sessions"("admin_user_id");

-- CreateIndex
CREATE INDEX "campus_verifications_user_id_submitted_at_idx" ON "campus_verifications"("user_id", "submitted_at");

-- CreateIndex
CREATE INDEX "campus_verifications_status_submitted_at_idx" ON "campus_verifications"("status", "submitted_at");

-- CreateIndex
CREATE UNIQUE INDEX "invite_codes_code_hash_key" ON "invite_codes"("code_hash");

-- CreateIndex
CREATE INDEX "invite_codes_enabled_expires_at_idx" ON "invite_codes"("enabled", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "invite_redemptions_user_id_key" ON "invite_redemptions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "invite_redemptions_invite_code_id_user_id_key" ON "invite_redemptions"("invite_code_id", "user_id");

-- CreateIndex
CREATE INDEX "listings_status_category_first_published_at_id_idx" ON "listings"("status", "category", "first_published_at", "id");

-- CreateIndex
CREATE INDEX "listings_seller_id_updated_at_idx" ON "listings"("seller_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "locations_name_key" ON "locations"("name");

-- CreateIndex
CREATE INDEX "locations_enabled_sort_order_idx" ON "locations"("enabled", "sort_order");

-- CreateIndex
CREATE INDEX "audit_logs_target_type_target_id_idx" ON "audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campus_verifications" ADD CONSTRAINT "campus_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campus_verifications" ADD CONSTRAINT "campus_verifications_reviewed_by_admin_id_fkey" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite_codes" ADD CONSTRAINT "invite_codes_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite_redemptions" ADD CONSTRAINT "invite_redemptions_invite_code_id_fkey" FOREIGN KEY ("invite_code_id") REFERENCES "invite_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite_redemptions" ADD CONSTRAINT "invite_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listings" ADD CONSTRAINT "listings_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_admin_id_fkey" FOREIGN KEY ("updated_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Domain checks not expressible in the Prisma schema
ALTER TABLE "listings"
    ADD CONSTRAINT "listings_price_range_check"
        CHECK ("original_price_cents" BETWEEN 1 AND 999999 AND "price_cents" BETWEEN 1 AND 999999),
    ADD CONSTRAINT "listings_price_not_above_original_check"
        CHECK ("price_cents" <= "original_price_cents"),
    ADD CONSTRAINT "listings_text_lengths_check"
        CHECK (char_length(btrim("title")) BETWEEN 1 AND 40
            AND char_length(btrim("author")) BETWEEN 1 AND 30
            AND char_length(btrim("condition_note")) BETWEEN 10 AND 300);

ALTER TABLE "invite_codes"
    ADD CONSTRAINT "invite_codes_use_bounds_check"
        CHECK ("max_uses" BETWEEN 1 AND 1000 AND "used_count" >= 0 AND "used_count" <= "max_uses");

ALTER TABLE "locations"
    ADD CONSTRAINT "locations_sort_order_non_negative_check"
        CHECK ("sort_order" >= 0);
