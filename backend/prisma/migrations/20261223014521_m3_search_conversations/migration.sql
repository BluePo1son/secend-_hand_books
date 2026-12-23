-- CreateEnum
CREATE TYPE "ConversationRole" AS ENUM ('BUYER', 'SELLER');

-- CreateEnum
CREATE TYPE "ConversationEntryKind" AS ENUM ('TEXT', 'RESERVATION_CARD');

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "last_entry_id" BIGINT,
    "last_entry_at" TIMESTAMPTZ(3),
    "last_entry_kind" "ConversationEntryKind",
    "last_entry_preview" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_participants" (
    "conversation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "ConversationRole" NOT NULL,
    "last_read_entry_id" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_participants_pkey" PRIMARY KEY ("conversation_id","user_id")
);

-- CreateTable
CREATE TABLE "conversation_entries" (
    "id" BIGSERIAL NOT NULL,
    "conversation_id" UUID NOT NULL,
    "kind" "ConversationEntryKind" NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "body" TEXT,
    "client_message_id" TEXT,
    "reservation_id" UUID,
    "card_snapshot" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversations_last_entry_at_id_idx" ON "conversations"("last_entry_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "conversations_listing_id_buyer_id_key" ON "conversations"("listing_id", "buyer_id");

-- CreateIndex
CREATE INDEX "conversation_participants_user_id_conversation_id_idx" ON "conversation_participants"("user_id", "conversation_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_entries_reservation_id_key" ON "conversation_entries"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_entries_conversation_id_actor_user_id_client_m_key" ON "conversation_entries"("conversation_id", "actor_user_id", "client_message_id");

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_participants" ADD CONSTRAINT "conversation_participants_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_participants" ADD CONSTRAINT "conversation_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_entries" ADD CONSTRAINT "conversation_entries_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_entries" ADD CONSTRAINT "conversation_entries_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M3 domain checks and covering index for unread aggregation (not expressible in schema.prisma)
ALTER TABLE "conversations"
    ADD CONSTRAINT "conversations_distinct_participants_check"
        CHECK ("buyer_id" <> "seller_id"),
    ADD CONSTRAINT "conversations_summary_consistent_check"
        CHECK (
            ("last_entry_id" IS NULL AND "last_entry_at" IS NULL AND "last_entry_kind" IS NULL AND "last_entry_preview" IS NULL)
            OR
            ("last_entry_id" IS NOT NULL AND "last_entry_at" IS NOT NULL AND "last_entry_kind" IS NOT NULL AND "last_entry_preview" IS NOT NULL)
        );

ALTER TABLE "conversation_participants"
    ADD CONSTRAINT "conversation_participants_read_cursor_non_negative_check"
        CHECK ("last_read_entry_id" >= 0);

ALTER TABLE "conversation_entries"
    ADD CONSTRAINT "conversation_entries_kind_payload_check"
        CHECK (
            (
                "kind" = 'TEXT'
                AND "body" IS NOT NULL
                AND char_length("body") BETWEEN 1 AND 500
                AND "client_message_id" IS NOT NULL
                AND char_length("client_message_id") BETWEEN 1 AND 100
                AND "reservation_id" IS NULL
                AND "card_snapshot" IS NULL
            )
            OR
            (
                "kind" = 'RESERVATION_CARD'
                AND "body" IS NULL
                AND "client_message_id" IS NULL
                AND "reservation_id" IS NOT NULL
                AND "card_snapshot" IS NOT NULL
                AND jsonb_typeof("card_snapshot") = 'object'
            )
        );

CREATE INDEX "conversation_entries_unread_idx"
    ON "conversation_entries" ("conversation_id", "id") INCLUDE ("actor_user_id");
