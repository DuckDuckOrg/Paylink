-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "s3_payment";

-- CreateEnum
CREATE TYPE "s3_payment"."CommissionStatus" AS ENUM ('ACCRUED', 'REVERSED');

-- CreateEnum
CREATE TYPE "s3_payment"."FeeFormulaType" AS ENUM ('FLAT', 'PERCENT_WITH_FLOOR', 'TIERED', 'ZERO');

-- CreateEnum
CREATE TYPE "s3_payment"."PromotionStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED');

-- CreateEnum
CREATE TYPE "s3_payment"."PaymentState" AS ENUM ('INITIATED', 'FUNDSHELD', 'SENTTOBILLER', 'UNKNOWN', 'PENDINGBATCH', 'COMPLETED', 'FAILED', 'REFUNDREQUESTED', 'REFUNDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "s3_payment"."PaymentActorType" AS ENUM ('CUSTOMER', 'AGENT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "s3_payment"."RetryKind" AS ENUM ('TIMEOUT_REQUERY', 'BATCH_RESULT');

-- CreateEnum
CREATE TYPE "s3_payment"."RetryStatus" AS ENUM ('PENDING', 'DONE', 'EXHAUSTED');

-- CreateEnum
CREATE TYPE "s3_payment"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED', 'CONFLICT');

-- CreateEnum
CREATE TYPE "s3_payment"."RefundRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "s3_payment"."RefundType" AS ENUM ('HOLD_RELEASE', 'FULL_REVERSAL');

-- CreateEnum
CREATE TYPE "s3_payment"."RefundRecordStatus" AS ENUM ('POSTED', 'REVERSAL_POSTED');

-- CreateEnum
CREATE TYPE "s3_payment"."ActorType" AS ENUM ('CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM');

-- CreateTable
CREATE TABLE "s3_payment"."agent_commission" (
    "commission_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "agent_id" UUID NOT NULL,
    "settlement_id" UUID,
    "ledger_transaction_id" UUID,
    "base_fee_egp" DECIMAL(14,2) NOT NULL,
    "rate_bps" INTEGER NOT NULL,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "status" "s3_payment"."CommissionStatus" NOT NULL,
    "reversal_of" UUID,
    "audit_id" UUID,
    "accrued_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_commission_pkey" PRIMARY KEY ("commission_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."fee_rule" (
    "fee_rule_id" UUID NOT NULL,
    "biller_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "formula_type" "s3_payment"."FeeFormulaType" NOT NULL,
    "flat_amount_egp" DECIMAL(14,2),
    "rate_bps" INTEGER,
    "min_fee_egp" DECIMAL(14,2),
    "max_fee_egp" DECIMAL(14,2),
    "tier_threshold_egp" DECIMAL(14,2),
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "created_by_staff_id" UUID NOT NULL,

    CONSTRAINT "fee_rule_pkey" PRIMARY KEY ("fee_rule_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."promotion" (
    "promotion_id" UUID NOT NULL,
    "biller_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "fee_override_egp" DECIMAL(14,2),
    "status" "s3_payment"."PromotionStatus" NOT NULL,
    "created_by_staff_id" UUID NOT NULL,

    CONSTRAINT "promotion_pkey" PRIMARY KEY ("promotion_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."quote" (
    "quote_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "biller_service_id" UUID NOT NULL,
    "fee_rule_id" UUID NOT NULL,
    "fee_rule_version" INTEGER NOT NULL,
    "promotion_id" UUID,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "fee_egp" DECIMAL(14,2) NOT NULL,
    "total_egp" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),

    CONSTRAINT "quote_pkey" PRIMARY KEY ("quote_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."payment" (
    "payment_ref" VARCHAR(40) NOT NULL,
    "customer_id" UUID NOT NULL,
    "agent_id" UUID,
    "wallet_id" UUID NOT NULL,
    "quote_id" UUID,
    "biller_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "fee_egp" DECIMAL(14,2) NOT NULL,
    "total_egp" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "state" "s3_payment"."PaymentState" NOT NULL,
    "state_version" INTEGER NOT NULL DEFAULT 0,
    "actor_type" "s3_payment"."PaymentActorType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "rejection_reason" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    "refund_deadline" TIMESTAMP(3),

    CONSTRAINT "payment_pkey" PRIMARY KEY ("payment_ref")
);

-- CreateTable
CREATE TABLE "s3_payment"."payment_state_history" (
    "history_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "from_state" VARCHAR(24),
    "to_state" VARCHAR(24) NOT NULL,
    "transition_event" VARCHAR(40) NOT NULL,
    "expected_state_version" INTEGER NOT NULL,
    "actor_type" VARCHAR(20) NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" VARCHAR(255),
    "occurred_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_state_history_pkey" PRIMARY KEY ("history_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."payment_retry" (
    "retry_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "retry_kind" "s3_payment"."RetryKind" NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "max_attempts" INTEGER NOT NULL,
    "next_due_at" TIMESTAMP(3) NOT NULL,
    "status" "s3_payment"."RetryStatus" NOT NULL,
    "last_result" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_retry_pkey" PRIMARY KEY ("retry_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."idempotency_record" (
    "idempotency_id" UUID NOT NULL,
    "actor_type" "s3_payment"."ActorType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "endpoint" VARCHAR(80) NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "response_snapshot" JSONB,
    "response_status" INTEGER,
    "status" "s3_payment"."IdempotencyStatus" NOT NULL,
    "payment_ref" VARCHAR(40),
    "started_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    "retention_until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_record_pkey" PRIMARY KEY ("idempotency_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."refund_request" (
    "refund_request_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "requested_by_customer_id" UUID,
    "prior_state" VARCHAR(24),
    "refund_deadline" TIMESTAMP(3) NOT NULL,
    "reason" VARCHAR(255),
    "status" "s3_payment"."RefundRequestStatus" NOT NULL,
    "approval_id" VARCHAR(80),
    "decision_id" VARCHAR(80),
    "approved_by_staff_id" UUID,
    "audit_id" UUID,
    "requested_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "refund_request_pkey" PRIMARY KEY ("refund_request_id")
);

-- CreateTable
CREATE TABLE "s3_payment"."refund_record" (
    "refund_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "refund_request_id" UUID,
    "refund_type" "s3_payment"."RefundType" NOT NULL,
    "principal_egp" DECIMAL(14,2) NOT NULL,
    "fee_egp" DECIMAL(14,2) NOT NULL,
    "commission_egp" DECIMAL(14,2) NOT NULL,
    "status" "s3_payment"."RefundRecordStatus" NOT NULL,
    "ledger_transaction_id" UUID,
    "audit_id" UUID,
    "reason" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_record_pkey" PRIMARY KEY ("refund_id")
);

-- CreateIndex
CREATE INDEX "agent_commission_agent_id_accrued_at_idx" ON "s3_payment"."agent_commission"("agent_id", "accrued_at");

-- CreateIndex
CREATE INDEX "agent_commission_reversal_of_idx" ON "s3_payment"."agent_commission"("reversal_of");

-- CreateIndex
CREATE UNIQUE INDEX "fee_rule_biller_id_version_key" ON "s3_payment"."fee_rule"("biller_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "payment_quote_id_key" ON "s3_payment"."payment"("quote_id");

-- CreateIndex
CREATE INDEX "payment_customer_id_created_at_idx" ON "s3_payment"."payment"("customer_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "payment_biller_id_state_created_at_idx" ON "s3_payment"."payment"("biller_id", "state", "created_at");

-- CreateIndex
CREATE INDEX "payment_state_updated_at_idx" ON "s3_payment"."payment"("state", "updated_at");

-- CreateIndex
CREATE INDEX "payment_state_refund_deadline_idx" ON "s3_payment"."payment"("state", "refund_deadline");

-- CreateIndex
CREATE INDEX "idempotency_record_status_started_at_idx" ON "s3_payment"."idempotency_record"("status", "started_at");

-- CreateIndex
CREATE INDEX "idempotency_record_retention_until_idx" ON "s3_payment"."idempotency_record"("retention_until");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_record_actor_type_actor_id_endpoint_idempotency_key" ON "s3_payment"."idempotency_record"("actor_type", "actor_id", "endpoint", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "refund_request_approval_id_key" ON "s3_payment"."refund_request"("approval_id");

-- CreateIndex
CREATE UNIQUE INDEX "refund_request_decision_id_key" ON "s3_payment"."refund_request"("decision_id");

-- CreateIndex
CREATE INDEX "refund_request_requested_by_customer_id_requested_at_idx" ON "s3_payment"."refund_request"("requested_by_customer_id", "requested_at");

-- CreateIndex
CREATE UNIQUE INDEX "refund_record_refund_request_id_key" ON "s3_payment"."refund_record"("refund_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "refund_record_ledger_transaction_id_key" ON "s3_payment"."refund_record"("ledger_transaction_id");

-- CreateIndex
CREATE INDEX "refund_record_refund_request_id_idx" ON "s3_payment"."refund_record"("refund_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "refund_record_payment_ref_refund_type_key" ON "s3_payment"."refund_record"("payment_ref", "refund_type");

-- AddForeignKey
ALTER TABLE "s3_payment"."agent_commission" ADD CONSTRAINT "agent_commission_payment_ref_fkey" FOREIGN KEY ("payment_ref") REFERENCES "s3_payment"."payment"("payment_ref") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."agent_commission" ADD CONSTRAINT "agent_commission_reversal_of_fkey" FOREIGN KEY ("reversal_of") REFERENCES "s3_payment"."agent_commission"("commission_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."quote" ADD CONSTRAINT "quote_fee_rule_id_fkey" FOREIGN KEY ("fee_rule_id") REFERENCES "s3_payment"."fee_rule"("fee_rule_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."quote" ADD CONSTRAINT "quote_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "s3_payment"."promotion"("promotion_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."payment" ADD CONSTRAINT "payment_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "s3_payment"."quote"("quote_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."payment_state_history" ADD CONSTRAINT "payment_state_history_payment_ref_fkey" FOREIGN KEY ("payment_ref") REFERENCES "s3_payment"."payment"("payment_ref") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."payment_retry" ADD CONSTRAINT "payment_retry_payment_ref_fkey" FOREIGN KEY ("payment_ref") REFERENCES "s3_payment"."payment"("payment_ref") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."idempotency_record" ADD CONSTRAINT "idempotency_record_payment_ref_fkey" FOREIGN KEY ("payment_ref") REFERENCES "s3_payment"."payment"("payment_ref") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."refund_request" ADD CONSTRAINT "refund_request_payment_ref_fkey" FOREIGN KEY ("payment_ref") REFERENCES "s3_payment"."payment"("payment_ref") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."refund_record" ADD CONSTRAINT "refund_record_payment_ref_fkey" FOREIGN KEY ("payment_ref") REFERENCES "s3_payment"."payment"("payment_ref") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s3_payment"."refund_record" ADD CONSTRAINT "refund_record_refund_request_id_fkey" FOREIGN KEY ("refund_request_id") REFERENCES "s3_payment"."refund_request"("refund_request_id") ON DELETE SET NULL ON UPDATE CASCADE;

