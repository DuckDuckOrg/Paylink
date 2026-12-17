-- CreateEnum
CREATE TYPE "s7_recon"."SettlementOutcome" AS ENUM ('SUCCESS', 'FAILED', 'PENDING', 'UNKNOWN');

-- CreateTable
CREATE TABLE "s7_recon"."settlement_line" (
    "settlement_line_id" UUID NOT NULL,
    "settlement_record_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "payment_ref" VARCHAR(40),
    "biller_reference" VARCHAR(80),
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(40) NOT NULL,
    "outcome" "s7_recon"."SettlementOutcome" NOT NULL,

    CONSTRAINT "settlement_line_pkey" PRIMARY KEY ("settlement_line_id")
);

-- CreateIndex
CREATE INDEX "settlement_line_settlement_record_id_idx" ON "s7_recon"."settlement_line"("settlement_record_id");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_line_settlement_record_id_line_no_key" ON "s7_recon"."settlement_line"("settlement_record_id", "line_no");

-- AddForeignKey
ALTER TABLE "s7_recon"."settlement_line" ADD CONSTRAINT "settlement_line_settlement_record_id_fkey" FOREIGN KEY ("settlement_record_id") REFERENCES "s7_recon"."settlement_record"("settlement_record_id") ON DELETE RESTRICT ON UPDATE CASCADE;
