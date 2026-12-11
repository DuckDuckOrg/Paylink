-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "s5_biller";

-- CreateEnum
CREATE TYPE "s5_biller"."BillerProtocol" AS ENUM ('REST_JSON', 'SOAP_XML', 'ASYNC_REST', 'CSV_BATCH');

-- CreateEnum
CREATE TYPE "s5_biller"."SettlementCycle" AS ENUM ('REAL_TIME', 'BATCH');

-- CreateEnum
CREATE TYPE "s5_biller"."FieldDataType" AS ENUM ('STRING', 'NUMBER', 'PHONE');

-- CreateEnum
CREATE TYPE "s5_biller"."BillerCallDirection" AS ENUM ('INQUIRY', 'PAYMENT', 'STATUS_QUERY');

-- CreateEnum
CREATE TYPE "s5_biller"."BillerCallOutcome" AS ENUM ('SUCCESS', 'REFUSAL', 'TIMEOUT', 'ERROR');

-- CreateEnum
CREATE TYPE "s5_biller"."BillerEventStatus" AS ENUM ('RECEIVED', 'CONSUMED', 'IGNORED', 'DISCREPANCY');

-- CreateEnum
CREATE TYPE "s5_biller"."BatchFileStatus" AS ENUM ('OPEN', 'SUBMITTED', 'RESULT_RECEIVED', 'ESCALATED');

-- CreateEnum
CREATE TYPE "s5_biller"."BatchItemStatus" AS ENUM ('SUBMITTED', 'SUCCESS', 'FAILURE');

-- CreateTable
CREATE TABLE "s5_biller"."biller" (
    "biller_id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "protocol" "s5_biller"."BillerProtocol" NOT NULL,
    "adapter_key" VARCHAR(60) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "timeout_ms" INTEGER NOT NULL,
    "settlement_cycle" "s5_biller"."SettlementCycle" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "biller_pkey" PRIMARY KEY ("biller_id")
);

-- CreateTable
CREATE TABLE "s5_biller"."biller_service" (
    "service_id" UUID NOT NULL,
    "biller_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "biller_service_pkey" PRIMARY KEY ("service_id")
);

-- CreateTable
CREATE TABLE "s5_biller"."service_input_field" (
    "field_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "field_name" VARCHAR(60) NOT NULL,
    "data_type" "s5_biller"."FieldDataType" NOT NULL,
    "required" BOOLEAN NOT NULL,
    "validation_regex" VARCHAR(255),
    "display_order" INTEGER NOT NULL,

    CONSTRAINT "service_input_field_pkey" PRIMARY KEY ("field_id")
);

-- CreateTable
CREATE TABLE "s5_biller"."biller_call" (
    "call_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40),
    "biller_id" UUID NOT NULL,
    "direction" "s5_biller"."BillerCallDirection" NOT NULL,
    "external_reference" VARCHAR(80),
    "request_hash" CHAR(64),
    "response_hash" CHAR(64),
    "outcome" "s5_biller"."BillerCallOutcome",
    "attempted_at" TIMESTAMP(3) NOT NULL,
    "latency_ms" INTEGER,

    CONSTRAINT "biller_call_pkey" PRIMARY KEY ("call_id")
);

-- CreateTable
CREATE TABLE "s5_biller"."biller_event" (
    "biller_id" UUID NOT NULL,
    "event_id" VARCHAR(80) NOT NULL,
    "nonce" VARCHAR(80) NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "payment_ref" VARCHAR(40),
    "event_at" TIMESTAMP(3) NOT NULL,
    "signature_verified_at" TIMESTAMP(3),
    "status" "s5_biller"."BillerEventStatus" NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumed_at" TIMESTAMP(3),

    CONSTRAINT "biller_event_pkey" PRIMARY KEY ("biller_id","event_id")
);

-- CreateTable
CREATE TABLE "s5_biller"."batch_file" (
    "batch_id" UUID NOT NULL,
    "biller_id" UUID NOT NULL,
    "file_name" VARCHAR(120) NOT NULL,
    "business_date" DATE NOT NULL,
    "checksum" CHAR(64) NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "result_received_at" TIMESTAMP(3),
    "status" "s5_biller"."BatchFileStatus" NOT NULL,

    CONSTRAINT "batch_file_pkey" PRIMARY KEY ("batch_id")
);

-- CreateTable
CREATE TABLE "s5_biller"."batch_item" (
    "batch_item_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "row_status" "s5_biller"."BatchItemStatus" NOT NULL,
    "result_code" VARCHAR(40),
    "result_received_at" TIMESTAMP(3),

    CONSTRAINT "batch_item_pkey" PRIMARY KEY ("batch_item_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "biller_code_key" ON "s5_biller"."biller"("code");

-- CreateIndex
CREATE UNIQUE INDEX "biller_service_biller_id_code_key" ON "s5_biller"."biller_service"("biller_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "service_input_field_service_id_field_name_key" ON "s5_biller"."service_input_field"("service_id", "field_name");

-- CreateIndex
CREATE UNIQUE INDEX "biller_event_nonce_key" ON "s5_biller"."biller_event"("nonce");

-- CreateIndex
CREATE INDEX "biller_event_payment_ref_status_idx" ON "s5_biller"."biller_event"("payment_ref", "status");

-- CreateIndex
CREATE INDEX "biller_event_status_received_at_idx" ON "s5_biller"."biller_event"("status", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "batch_item_payment_ref_key" ON "s5_biller"."batch_item"("payment_ref");

-- AddForeignKey
ALTER TABLE "s5_biller"."biller_service" ADD CONSTRAINT "biller_service_biller_id_fkey" FOREIGN KEY ("biller_id") REFERENCES "s5_biller"."biller"("biller_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s5_biller"."service_input_field" ADD CONSTRAINT "service_input_field_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "s5_biller"."biller_service"("service_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s5_biller"."biller_call" ADD CONSTRAINT "biller_call_biller_id_fkey" FOREIGN KEY ("biller_id") REFERENCES "s5_biller"."biller"("biller_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s5_biller"."biller_event" ADD CONSTRAINT "biller_event_biller_id_fkey" FOREIGN KEY ("biller_id") REFERENCES "s5_biller"."biller"("biller_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s5_biller"."batch_file" ADD CONSTRAINT "batch_file_biller_id_fkey" FOREIGN KEY ("biller_id") REFERENCES "s5_biller"."biller"("biller_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s5_biller"."batch_item" ADD CONSTRAINT "batch_item_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "s5_biller"."batch_file"("batch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

