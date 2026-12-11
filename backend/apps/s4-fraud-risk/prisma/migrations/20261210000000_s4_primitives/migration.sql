-- CreateEnum
CREATE TYPE "s4_fraud"."ActorType" AS ENUM ('CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "s4_fraud"."OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "s4_fraud"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED', 'CONFLICT');

-- CreateTable
CREATE TABLE "s4_fraud"."outbox_event" (
    "event_id" UUID NOT NULL,
    "sequence_no" BIGSERIAL NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "aggregate_type" VARCHAR(60) NOT NULL,
    "aggregate_id" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "status" "s4_fraud"."OutboxStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s4_fraud"."idempotency_record" (
    "idempotency_id" UUID NOT NULL,
    "actor_type" "s4_fraud"."ActorType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "endpoint" VARCHAR(80) NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "response_snapshot" JSONB,
    "response_status" INTEGER,
    "status" "s4_fraud"."IdempotencyStatus" NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    "retention_until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_record_pkey" PRIMARY KEY ("idempotency_id")
);

-- CreateTable
CREATE TABLE "s4_fraud"."velocity_block" (
    "block_id" UUID NOT NULL,
    "subject_type" VARCHAR(20) NOT NULL,
    "subject_id" UUID NOT NULL,
    "reason" VARCHAR(80) NOT NULL,
    "attempt_count" INTEGER NOT NULL,
    "window_start" TIMESTAMP(3) NOT NULL,
    "window_end" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "audit_id" UUID,

    CONSTRAINT "velocity_block_pkey" PRIMARY KEY ("block_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_sequence_no_key" ON "s4_fraud"."outbox_event"("sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_sequence_no_idx" ON "s4_fraud"."outbox_event"("status", "sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_occurred_at_idx" ON "s4_fraud"."outbox_event"("status", "occurred_at");

-- CreateIndex
CREATE INDEX "outbox_event_aggregate_type_aggregate_id_idx" ON "s4_fraud"."outbox_event"("aggregate_type", "aggregate_id");

-- CreateIndex
CREATE INDEX "idempotency_record_status_started_at_idx" ON "s4_fraud"."idempotency_record"("status", "started_at");

-- CreateIndex
CREATE INDEX "idempotency_record_retention_until_idx" ON "s4_fraud"."idempotency_record"("retention_until");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_record_actor_type_actor_id_endpoint_idempotency_key" ON "s4_fraud"."idempotency_record"("actor_type", "actor_id", "endpoint", "idempotency_key");

-- CreateIndex
CREATE INDEX "velocity_block_subject_id_window_end_idx" ON "s4_fraud"."velocity_block"("subject_id", "window_end");

-- CreateIndex
CREATE UNIQUE INDEX "velocity_block_subject_type_subject_id_window_start_key" ON "s4_fraud"."velocity_block"("subject_type", "subject_id", "window_start");

