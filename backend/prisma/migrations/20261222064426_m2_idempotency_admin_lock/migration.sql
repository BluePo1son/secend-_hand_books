-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN     "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locked_until" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_user_id_scope_idempotency_key_key" ON "idempotency_records"("user_id", "scope", "idempotency_key");

ALTER TABLE "admin_users"
    ADD CONSTRAINT "admin_users_failed_login_attempts_non_negative_check"
        CHECK ("failed_login_attempts" >= 0);

ALTER TABLE "idempotency_records"
    ADD CONSTRAINT "idempotency_records_response_expiry_check"
        CHECK ("response_status" BETWEEN 200 AND 299 AND "expires_at" > "created_at");
