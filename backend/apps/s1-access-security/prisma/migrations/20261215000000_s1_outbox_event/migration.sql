CREATE TYPE "s1_access"."OutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED');

CREATE TABLE "s1_access"."outbox_event" (
    "event_id" UUID NOT NULL,
    "sequence_no" BIGSERIAL NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "aggregate_type" VARCHAR(60) NOT NULL,
    "aggregate_id" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "locked_at" TIMESTAMP(3),
    "claim_token" VARCHAR(120),
    "last_error" VARCHAR(500),
    "status" "s1_access"."OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("event_id")
);

CREATE UNIQUE INDEX "outbox_event_sequence_no_key" ON "s1_access"."outbox_event"("sequence_no");
CREATE INDEX "outbox_event_status_sequence_no_idx" ON "s1_access"."outbox_event"("status", "sequence_no");
CREATE INDEX "outbox_event_status_occurred_at_idx" ON "s1_access"."outbox_event"("status", "occurred_at");
CREATE INDEX "outbox_event_status_locked_at_idx" ON "s1_access"."outbox_event"("status", "locked_at");
CREATE INDEX "outbox_event_aggregate_type_aggregate_id_idx" ON "s1_access"."outbox_event"("aggregate_type", "aggregate_id");
