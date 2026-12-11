-- CreateEnum
CREATE TYPE "s3_payment"."OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "s3_payment"."SagaStatus" AS ENUM ('STARTED', 'COMPLETED', 'COMPENSATING', 'COMPENSATED', 'FAILED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "s3_payment"."SagaStepStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'COMPENSATED');

-- CreateEnum
CREATE TYPE "s3_payment"."ArchiveStatus" AS ENUM ('PENDING', 'EXPORTED');

-- CreateTable
CREATE TABLE "s3_payment"."outbox_event" (
    "event_id" UUID NOT NULL,
    "sequence_no" BIGSERIAL NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "aggregate_type" VARCHAR(60) NOT NULL,
    "aggregate_id" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "status" "s3_payment"."OutboxStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."saga_instance" (
    "saga_id" UUID NOT NULL,
    "saga_type" VARCHAR(40) NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "status" "s3_payment"."SagaStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saga_instance_pkey" PRIMARY KEY ("saga_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."saga_step" (
    "saga_id" UUID NOT NULL,
    "step" VARCHAR(20) NOT NULL,
    "status" "s3_payment"."SagaStepStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "compensation" VARCHAR(40),
    "next_attempt_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saga_step_pkey" PRIMARY KEY ("saga_id","step")
);

-- CreateTable
CREATE TABLE "s3_payment"."processed_event" (
    "event_id" UUID NOT NULL,
    "consumer" VARCHAR(80) NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."archive_manifest" (
    "manifest_id" UUID NOT NULL,
    "table_name" VARCHAR(80) NOT NULL,
    "range_start" TIMESTAMP(3) NOT NULL,
    "range_end" TIMESTAMP(3) NOT NULL,
    "row_count" INTEGER NOT NULL,
    "object_key" VARCHAR(255) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "s3_payment"."ArchiveStatus" NOT NULL,
    "exported_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archive_manifest_pkey" PRIMARY KEY ("manifest_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_sequence_no_key" ON "s3_payment"."outbox_event"("sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_sequence_no_idx" ON "s3_payment"."outbox_event"("status", "sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_occurred_at_idx" ON "s3_payment"."outbox_event"("status", "occurred_at");

-- CreateIndex
CREATE INDEX "outbox_event_aggregate_type_aggregate_id_idx" ON "s3_payment"."outbox_event"("aggregate_type", "aggregate_id");

-- CreateIndex
CREATE INDEX "saga_instance_status_idx" ON "s3_payment"."saga_instance"("status");

-- CreateIndex
CREATE UNIQUE INDEX "saga_instance_saga_type_payment_ref_key" ON "s3_payment"."saga_instance"("saga_type", "payment_ref");

-- CreateIndex
CREATE INDEX "saga_step_status_next_attempt_at_idx" ON "s3_payment"."saga_step"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "archive_manifest_table_name_range_start_range_end_idx" ON "s3_payment"."archive_manifest"("table_name", "range_start", "range_end");

-- AddForeignKey
ALTER TABLE "s3_payment"."saga_step" ADD CONSTRAINT "saga_step_saga_id_fkey" FOREIGN KEY ("saga_id") REFERENCES "s3_payment"."saga_instance"("saga_id") ON DELETE CASCADE ON UPDATE CASCADE;

