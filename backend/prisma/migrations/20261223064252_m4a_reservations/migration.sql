-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('PENDING_CONFIRMATION', 'CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ReservationCancelActor" AS ENUM ('BUYER', 'SELLER', 'PLATFORM');

-- CreateTable
CREATE TABLE "reservations" (
    "id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "slot_start" TIMESTAMPTZ(3) NOT NULL,
    "slot_end" TIMESTAMPTZ(3) NOT NULL,
    "location_id" UUID NOT NULL,
    "location_name_snapshot" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "confirmation_deadline" TIMESTAMPTZ(3) NOT NULL,
    "responded_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by" "ReservationCancelActor",
    "cancel_reason" TEXT,
    "reject_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservations_buyer_id_created_at_id_idx" ON "reservations"("buyer_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "reservations_seller_id_status_created_at_id_idx" ON "reservations"("seller_id", "status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "reservations_status_confirmation_deadline_id_idx" ON "reservations"("status", "confirmation_deadline", "id");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M4A domain constraints and partial unique index (not expressible in Prisma schema)
ALTER TABLE "reservations"
    ADD CONSTRAINT "reservations_distinct_participants_check"
        CHECK ("buyer_id" <> "seller_id"),
    ADD CONSTRAINT "reservations_time_window_check"
        CHECK ("slot_end" > "slot_start" AND "confirmation_deadline" <= "slot_start"),
    ADD CONSTRAINT "reservations_text_lengths_check"
        CHECK (
            char_length("note") <= 100
            AND ("reject_reason" IS NULL OR char_length("reject_reason") <= 100)
            AND ("cancel_reason" IS NULL OR char_length("cancel_reason") <= 100)
            AND char_length("location_name_snapshot") > 0
        ),
    ADD CONSTRAINT "reservations_status_consistency_check"
        CHECK (
            (
                "status" = 'PENDING_CONFIRMATION'
                AND "responded_at" IS NULL
                AND "completed_at" IS NULL
                AND "cancelled_at" IS NULL
                AND "cancelled_by" IS NULL
                AND "cancel_reason" IS NULL
                AND "reject_reason" IS NULL
            )
            OR
            (
                "status" = 'CONFIRMED'
                AND "responded_at" IS NOT NULL
                AND "completed_at" IS NULL
                AND "cancelled_at" IS NULL
                AND "cancelled_by" IS NULL
                AND "cancel_reason" IS NULL
                AND "reject_reason" IS NULL
            )
            OR
            (
                "status" = 'COMPLETED'
                AND "responded_at" IS NOT NULL
                AND "completed_at" IS NOT NULL
                AND "cancelled_at" IS NULL
                AND "cancelled_by" IS NULL
                AND "cancel_reason" IS NULL
                AND "reject_reason" IS NULL
            )
            OR
            (
                "status" = 'REJECTED'
                AND "responded_at" IS NOT NULL
                AND "completed_at" IS NULL
                AND "cancelled_at" IS NULL
                AND "cancelled_by" IS NULL
                AND "cancel_reason" IS NULL
                AND "reject_reason" IS NOT NULL
            )
            OR
            (
                "status" = 'CANCELLED'
                AND "completed_at" IS NULL
                AND "cancelled_at" IS NOT NULL
                AND "cancelled_by" IS NOT NULL
                AND "cancel_reason" IS NOT NULL
                AND "reject_reason" IS NULL
            )
            OR
            (
                "status" = 'EXPIRED'
                AND "responded_at" IS NULL
                AND "completed_at" IS NULL
                AND "cancelled_at" IS NULL
                AND "cancelled_by" IS NULL
                AND "cancel_reason" IS NULL
                AND "reject_reason" IS NULL
            )
        );

CREATE UNIQUE INDEX "reservations_one_active_per_listing"
    ON "reservations" ("listing_id")
    WHERE "status" IN ('PENDING_CONFIRMATION', 'CONFIRMED');
