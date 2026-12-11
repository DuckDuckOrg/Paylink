-- CreateEnum
CREATE TYPE "s6_notification"."ArchiveStatus" AS ENUM ('PENDING', 'EXPORTED');

-- CreateTable
CREATE TABLE "s6_notification"."processed_event" (
    "event_id" UUID NOT NULL,
    "consumer" VARCHAR(80) NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "s6_notification"."archive_manifest" (
    "manifest_id" UUID NOT NULL,
    "table_name" VARCHAR(80) NOT NULL,
    "range_start" TIMESTAMP(3) NOT NULL,
    "range_end" TIMESTAMP(3) NOT NULL,
    "row_count" INTEGER NOT NULL,
    "object_key" VARCHAR(255) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "s6_notification"."ArchiveStatus" NOT NULL,
    "exported_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archive_manifest_pkey" PRIMARY KEY ("manifest_id")
);

-- CreateIndex
CREATE INDEX "archive_manifest_table_name_range_start_range_end_idx" ON "s6_notification"."archive_manifest"("table_name", "range_start", "range_end");

