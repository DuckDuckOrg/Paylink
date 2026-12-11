-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "s6_notification";

-- CreateEnum
CREATE TYPE "s6_notification"."OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "s6_notification"."NotificationChannel" AS ENUM ('SMS', 'PUSH');

-- CreateEnum
CREATE TYPE "s6_notification"."NotificationTaskStatus" AS ENUM ('PENDING', 'SENT', 'UNDELIVERED');

-- CreateTable
CREATE TABLE "s6_notification"."outbox_event" (
    "event_id" UUID NOT NULL,
    "sequence_no" BIGSERIAL NOT NULL,
    "payment_ref" VARCHAR(40),
    "event_type" VARCHAR(60) NOT NULL,
    "aggregate_type" VARCHAR(60) NOT NULL,
    "aggregate_id" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "status" "s6_notification"."OutboxStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s6_notification"."notification_task" (
    "notification_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40),
    "event_id" UUID,
    "event_key" VARCHAR(80) NOT NULL,
    "channel" "s6_notification"."NotificationChannel" NOT NULL,
    "dedup_key" VARCHAR(120) NOT NULL,
    "status" "s6_notification"."NotificationTaskStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_due_at" TIMESTAMP(3) NOT NULL,
    "delivered_at" TIMESTAMP(3),

    CONSTRAINT "notification_task_pkey" PRIMARY KEY ("notification_id")
);

-- CreateTable
CREATE TABLE "s6_notification"."notification_delivery" (
    "delivery_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "event_id" UUID,
    "channel" "s6_notification"."NotificationChannel" NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "provider_status" VARCHAR(40),
    "error_code" VARCHAR(40),
    "attempted_at" TIMESTAMP(3) NOT NULL,
    "delivered_at" TIMESTAMP(3),

    CONSTRAINT "notification_delivery_pkey" PRIMARY KEY ("delivery_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_sequence_no_key" ON "s6_notification"."outbox_event"("sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_sequence_no_idx" ON "s6_notification"."outbox_event"("status", "sequence_no");

-- CreateIndex
CREATE INDEX "outbox_event_status_occurred_at_idx" ON "s6_notification"."outbox_event"("status", "occurred_at");

-- CreateIndex
CREATE INDEX "outbox_event_payment_ref_idx" ON "s6_notification"."outbox_event"("payment_ref");

-- CreateIndex
CREATE UNIQUE INDEX "notification_task_dedup_key_key" ON "s6_notification"."notification_task"("dedup_key");

-- CreateIndex
CREATE INDEX "notification_task_status_next_due_at_idx" ON "s6_notification"."notification_task"("status", "next_due_at");

-- CreateIndex
CREATE INDEX "notification_delivery_notification_id_attempt_no_idx" ON "s6_notification"."notification_delivery"("notification_id", "attempt_no");

-- CreateIndex
CREATE INDEX "notification_delivery_event_id_idx" ON "s6_notification"."notification_delivery"("event_id");

-- AddForeignKey
ALTER TABLE "s6_notification"."notification_task" ADD CONSTRAINT "notification_task_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "s6_notification"."outbox_event"("event_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s6_notification"."notification_delivery" ADD CONSTRAINT "notification_delivery_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "s6_notification"."notification_task"("notification_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s6_notification"."notification_delivery" ADD CONSTRAINT "notification_delivery_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "s6_notification"."outbox_event"("event_id") ON DELETE SET NULL ON UPDATE CASCADE;

