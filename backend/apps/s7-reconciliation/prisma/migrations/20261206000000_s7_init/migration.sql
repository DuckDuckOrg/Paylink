-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "s7_recon";

-- CreateEnum
CREATE TYPE "s7_recon"."SettlementRecordStatus" AS ENUM ('IMPORTED', 'PROCESSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "s7_recon"."ReconciliationRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "s7_recon"."DiscrepancyType" AS ENUM ('MISSING', 'AMOUNT_MISMATCH', 'STATUS_MISMATCH', 'STALE_SUCCESS', 'LATE_CAPTURE');

-- CreateEnum
CREATE TYPE "s7_recon"."DiscrepancyStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateTable
CREATE TABLE "s7_recon"."settlement_record" (
    "settlement_record_id" UUID NOT NULL,
    "biller_id" UUID NOT NULL,
    "file_name" VARCHAR(120) NOT NULL,
    "business_date" DATE NOT NULL,
    "checksum" CHAR(64) NOT NULL,
    "total_egp" DECIMAL(14,2) NOT NULL,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "s7_recon"."SettlementRecordStatus" NOT NULL,

    CONSTRAINT "settlement_record_pkey" PRIMARY KEY ("settlement_record_id")
);

-- CreateTable
CREATE TABLE "s7_recon"."reconciliation_run" (
    "run_id" UUID NOT NULL,
    "run_no" INTEGER NOT NULL,
    "settlement_record_id" UUID NOT NULL,
    "biller_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "status" "s7_recon"."ReconciliationRunStatus" NOT NULL,
    "started_by_staff_id" UUID,
    "started_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "reconciliation_run_pkey" PRIMARY KEY ("run_id")
);

-- CreateTable
CREATE TABLE "s7_recon"."reconciliation_discrepancy" (
    "discrepancy_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "settlement_record_id" UUID,
    "biller_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40),
    "discrepancy_type" "s7_recon"."DiscrepancyType" NOT NULL,
    "status" "s7_recon"."DiscrepancyStatus" NOT NULL,
    "detected_at" TIMESTAMP(3) NOT NULL,
    "resolved_by_staff_id" UUID,
    "resolution_notes" VARCHAR(500),

    CONSTRAINT "reconciliation_discrepancy_pkey" PRIMARY KEY ("discrepancy_id")
);

-- CreateIndex
CREATE INDEX "settlement_record_status_idx" ON "s7_recon"."settlement_record"("status");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_record_biller_id_business_date_file_name_key" ON "s7_recon"."settlement_record"("biller_id", "business_date", "file_name");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_run_settlement_record_id_key" ON "s7_recon"."reconciliation_run"("settlement_record_id");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_run_biller_id_business_date_run_no_key" ON "s7_recon"."reconciliation_run"("biller_id", "business_date", "run_no");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancy_run_id_status_idx" ON "s7_recon"."reconciliation_discrepancy"("run_id", "status");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancy_settlement_record_id_idx" ON "s7_recon"."reconciliation_discrepancy"("settlement_record_id");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_discrepancy_payment_ref_discrepancy_type_run_key" ON "s7_recon"."reconciliation_discrepancy"("payment_ref", "discrepancy_type", "run_id");

-- AddForeignKey
ALTER TABLE "s7_recon"."reconciliation_run" ADD CONSTRAINT "reconciliation_run_settlement_record_id_fkey" FOREIGN KEY ("settlement_record_id") REFERENCES "s7_recon"."settlement_record"("settlement_record_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s7_recon"."reconciliation_discrepancy" ADD CONSTRAINT "reconciliation_discrepancy_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "s7_recon"."reconciliation_run"("run_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s7_recon"."reconciliation_discrepancy" ADD CONSTRAINT "reconciliation_discrepancy_settlement_record_id_fkey" FOREIGN KEY ("settlement_record_id") REFERENCES "s7_recon"."settlement_record"("settlement_record_id") ON DELETE SET NULL ON UPDATE CASCADE;

