-- CreateEnum
CREATE TYPE "s2_account"."OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "s2_account"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED', 'CONFLICT');

-- CreateEnum
CREATE TYPE "s2_account"."ArchiveStatus" AS ENUM ('PENDING', 'EXPORTED');

-- CreateTable
CREATE TABLE "s2_account"."outbox_event" (
    "event_id" UUID NOT NULL,
    "sequence_no" BIGSERIAL NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "aggregate_type" VARCHAR(60) NOT NULL,
    "aggregate_id" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "status" "s2_account"."OutboxStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s2_account"."idempotency_record" (
    "idempotency_id" UUID NOT NULL,
    "actor_type" "s2_account"."ActorType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "endpoint" VARCHAR(80) NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "response_snapshot" JSONB,
    "response_status" INTEGER,
    "status" "s2_account"."IdempotencyStatus" NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    "retention_until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_record_pkey" PRIMARY KEY ("idempotency_id")
);

-- CreateTable
CREATE TABLE "s2_account"."processed_event" (
    "event_id" UUID NOT NULL,
    "consumer" VARCHAR(80) NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s2_account"."archive_manifest" (
    "manifest_id" UUID NOT NULL,
    "table_name" VARCHAR(80) NOT NULL,
    "range_start" TIMESTAMP(3) NOT NULL,
    "range_end" TIMESTAMP(3) NOT NULL,
    "row_count" INTEGER NOT NULL,
    "object_key" VARCHAR(255) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "s2_account"."ArchiveStatus" NOT NULL,
    "exported_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archive_manifest_pkey" PRIMARY KEY ("manifest_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_sequence_no_key" ON "s2_account"."outbox_event"("sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_sequence_no_idx" ON "s2_account"."outbox_event"("status", "sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_occurred_at_idx" ON "s2_account"."outbox_event"("status", "occurred_at");

-- CreateIndex
CREATE INDEX "outbox_event_aggregate_type_aggregate_id_idx" ON "s2_account"."outbox_event"("aggregate_type", "aggregate_id");

-- CreateIndex
CREATE INDEX "idempotency_record_status_started_at_idx" ON "s2_account"."idempotency_record"("status", "started_at");

-- CreateIndex
CREATE INDEX "idempotency_record_retention_until_idx" ON "s2_account"."idempotency_record"("retention_until");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_record_actor_type_actor_id_endpoint_idempotency_key" ON "s2_account"."idempotency_record"("actor_type", "actor_id", "endpoint", "idempotency_key");

-- CreateIndex
CREATE INDEX "archive_manifest_table_name_range_start_range_end_idx" ON "s2_account"."archive_manifest"("table_name", "range_start", "range_end");

