-- CreateEnum
CREATE TYPE "s7_recon"."ArchiveStatus" AS ENUM ('PENDING', 'EXPORTED');

-- CreateTable
CREATE TABLE "s7_recon"."processed_event" (
    "event_id" UUID NOT NULL,
    "consumer" VARCHAR(80) NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s7_recon"."archive_manifest" (
    "manifest_id" UUID NOT NULL,
    "table_name" VARCHAR(80) NOT NULL,
    "range_start" TIMESTAMP(3) NOT NULL,
    "range_end" TIMESTAMP(3) NOT NULL,
    "row_count" INTEGER NOT NULL,
    "object_key" VARCHAR(255) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "s7_recon"."ArchiveStatus" NOT NULL,
    "exported_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archive_manifest_pkey" PRIMARY KEY ("manifest_id")
);

-- CreateTable
CREATE TABLE "s7_recon"."recon_projection" (
    "projection_id" UUID NOT NULL,
    "aggregate_type" VARCHAR(40) NOT NULL,
    "aggregate_id" VARCHAR(60) NOT NULL,
    "event_id" UUID NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "as_of" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recon_projection_pkey" PRIMARY KEY ("projection_id")
);

-- CreateIndex
CREATE INDEX "archive_manifest_table_name_range_start_range_end_idx" ON "s7_recon"."archive_manifest"("table_name", "range_start", "range_end");

-- CreateIndex
CREATE INDEX "recon_projection_aggregate_type_aggregate_id_occurred_at_idx" ON "s7_recon"."recon_projection"("aggregate_type", "aggregate_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "recon_projection_aggregate_type_aggregate_id_event_id_key" ON "s7_recon"."recon_projection"("aggregate_type", "aggregate_id", "event_id");

