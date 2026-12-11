-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "s2_account";

-- CreateEnum
CREATE TYPE "s2_account"."VerificationTier" AS ENUM ('BASIC', 'VERIFIED');

-- CreateEnum
CREATE TYPE "s2_account"."AccountStatus" AS ENUM ('ACTIVE', 'BLOCKED');

-- CreateEnum
CREATE TYPE "s2_account"."StaffRole" AS ENUM ('ADMIN', 'SUPPORT', 'AUDITOR', 'SYSTEM');

-- CreateEnum
CREATE TYPE "s2_account"."StaffStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "s2_account"."BlockSubjectType" AS ENUM ('CUSTOMER', 'AGENT');

-- CreateEnum
CREATE TYPE "s2_account"."WalletType" AS ENUM ('CUSTOMER_WALLET', 'AGENT_FLOAT');

-- CreateEnum
CREATE TYPE "s2_account"."WalletStatus" AS ENUM ('ACTIVE', 'FROZEN');

-- CreateEnum
CREATE TYPE "s2_account"."LedgerAccountType" AS ENUM ('CUSTOMER_WALLET', 'AGENT_FLOAT', 'CLEARING', 'FEE_REVENUE', 'COMMISSION_PAYABLE', 'SUSPENSE');

-- CreateEnum
CREATE TYPE "s2_account"."LedgerAccountStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "s2_account"."LedgerTransactionType" AS ENUM ('TOPUP', 'HOLD', 'HOLD_RELEASE', 'SETTLEMENT', 'FEE', 'COMMISSION', 'COMMISSION_REVERSAL', 'REFUND');

-- CreateEnum
CREATE TYPE "s2_account"."LedgerDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "s2_account"."LedgerEffect" AS ENUM ('PRINCIPAL', 'HOLD', 'FEE', 'COMMISSION');

-- CreateEnum
CREATE TYPE "s2_account"."HoldStatus" AS ENUM ('ACTIVE', 'RELEASED', 'SETTLED');

-- CreateEnum
CREATE TYPE "s2_account"."ActorType" AS ENUM ('CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM');

-- CreateTable
CREATE TABLE "s2_account"."HealthProbe" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthProbe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "s2_account"."customer" (
    "customer_id" UUID NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "national_id_hash" CHAR(64) NOT NULL,
    "verification_tier" "s2_account"."VerificationTier" NOT NULL,
    "account_status" "s2_account"."AccountStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "customer_pkey" PRIMARY KEY ("customer_id")
);

-- CreateTable
CREATE TABLE "s2_account"."agent" (
    "agent_id" UUID NOT NULL,
    "terminal_id" VARCHAR(40) NOT NULL,
    "business_name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "account_status" "s2_account"."AccountStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_pkey" PRIMARY KEY ("agent_id")
);

-- CreateTable
CREATE TABLE "s2_account"."staff_user" (
    "staff_id" UUID NOT NULL,
    "email" VARCHAR(120) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "role" "s2_account"."StaffRole" NOT NULL,
    "account_status" "s2_account"."StaffStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_user_pkey" PRIMARY KEY ("staff_id")
);

-- CreateTable
CREATE TABLE "s2_account"."account_block" (
    "block_id" UUID NOT NULL,
    "subject_type" "s2_account"."BlockSubjectType" NOT NULL,
    "customer_id" UUID,
    "agent_id" UUID,
    "causing_payment_ref" VARCHAR(40),
    "audit_id" UUID,
    "reason_code" VARCHAR(40) NOT NULL,
    "reason_text" VARCHAR(255) NOT NULL,
    "blocked_until" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_staff_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_block_pkey" PRIMARY KEY ("block_id")
);

-- CreateTable
CREATE TABLE "s2_account"."wallet" (
    "wallet_id" UUID NOT NULL,
    "customer_id" UUID,
    "agent_id" UUID,
    "wallet_type" "s2_account"."WalletType" NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "account_status" "s2_account"."WalletStatus" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "wallet_pkey" PRIMARY KEY ("wallet_id")
);

-- CreateTable
CREATE TABLE "s2_account"."wallet_balance_projection" (
    "wallet_id" UUID NOT NULL,
    "available_egp" DECIMAL(14,2) NOT NULL,
    "held_egp" DECIMAL(14,2) NOT NULL,
    "source_position" BIGINT NOT NULL,
    "rebuilt_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallet_balance_projection_pkey" PRIMARY KEY ("wallet_id")
);

-- CreateTable
CREATE TABLE "s2_account"."ledger_account" (
    "ledger_account_id" UUID NOT NULL,
    "account_code" VARCHAR(40) NOT NULL,
    "account_type" "s2_account"."LedgerAccountType" NOT NULL,
    "wallet_id" UUID,
    "currency" CHAR(3) NOT NULL,
    "account_status" "s2_account"."LedgerAccountStatus" NOT NULL,

    CONSTRAINT "ledger_account_pkey" PRIMARY KEY ("ledger_account_id")
);

-- CreateTable
CREATE TABLE "s2_account"."ledger_transaction" (
    "transaction_id" UUID NOT NULL,
    "reference" VARCHAR(60) NOT NULL,
    "transaction_type" "s2_account"."LedgerTransactionType" NOT NULL,
    "payment_ref" VARCHAR(40),
    "audit_id" UUID,
    "total_egp" DECIMAL(14,2) NOT NULL,
    "reversal_of" UUID,
    "actor_type" "s2_account"."ActorType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ledger_transaction_pkey" PRIMARY KEY ("transaction_id")
);

-- CreateTable
CREATE TABLE "s2_account"."ledger_line" (
    "line_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "ledger_account_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40),
    "audit_id" UUID,
    "direction" "s2_account"."LedgerDirection" NOT NULL,
    "effect" "s2_account"."LedgerEffect" NOT NULL,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "sequence_no" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_line_pkey" PRIMARY KEY ("line_id")
);

-- CreateTable
CREATE TABLE "s2_account"."fund_hold" (
    "hold_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "wallet_id" UUID NOT NULL,
    "ledger_transaction_id" UUID,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "status" "s2_account"."HoldStatus" NOT NULL,
    "audit_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "fund_hold_pkey" PRIMARY KEY ("hold_id")
);

-- CreateTable
CREATE TABLE "s2_account"."hold_release" (
    "release_id" UUID NOT NULL,
    "hold_id" UUID NOT NULL,
    "refund_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "ledger_transaction_id" UUID,
    "amount_egp" DECIMAL(14,2) NOT NULL,
    "reason" VARCHAR(255),
    "audit_id" UUID,
    "released_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hold_release_pkey" PRIMARY KEY ("release_id")
);

-- CreateTable
CREATE TABLE "s2_account"."settlement" (
    "settlement_id" UUID NOT NULL,
    "payment_ref" VARCHAR(40) NOT NULL,
    "hold_id" UUID NOT NULL,
    "settlement_record_id" UUID,
    "ledger_transaction_id" UUID,
    "principal_egp" DECIMAL(14,2) NOT NULL,
    "fee_egp" DECIMAL(14,2) NOT NULL,
    "audit_id" UUID,
    "settled_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settlement_pkey" PRIMARY KEY ("settlement_id")
);

-- CreateTable
CREATE TABLE "s2_account"."audit_record" (
    "audit_id" UUID NOT NULL,
    "actor_type" "s2_account"."ActorType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "actor_label" VARCHAR(80) NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(60) NOT NULL,
    "payment_ref" VARCHAR(40),
    "reason" VARCHAR(255),
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "retention_until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audit_record_pkey" PRIMARY KEY ("audit_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_phone_key" ON "s2_account"."customer"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "agent_terminal_id_key" ON "s2_account"."agent"("terminal_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_email_key" ON "s2_account"."staff_user"("email");

-- CreateIndex
CREATE INDEX "account_block_subject_type_customer_id_agent_id_active_idx" ON "s2_account"."account_block"("subject_type", "customer_id", "agent_id", "active");

-- CreateIndex
CREATE INDEX "account_block_causing_payment_ref_idx" ON "s2_account"."account_block"("causing_payment_ref");

-- CreateIndex
CREATE INDEX "account_block_audit_id_idx" ON "s2_account"."account_block"("audit_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_account_code_key" ON "s2_account"."ledger_account"("account_code");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_wallet_id_key" ON "s2_account"."ledger_account"("wallet_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transaction_reference_key" ON "s2_account"."ledger_transaction"("reference");

-- CreateIndex
CREATE INDEX "ledger_transaction_payment_ref_idx" ON "s2_account"."ledger_transaction"("payment_ref");

-- CreateIndex
CREATE INDEX "ledger_transaction_audit_id_idx" ON "s2_account"."ledger_transaction"("audit_id");

-- CreateIndex
CREATE INDEX "ledger_line_transaction_id_idx" ON "s2_account"."ledger_line"("transaction_id");

-- CreateIndex
CREATE INDEX "ledger_line_ledger_account_id_sequence_no_idx" ON "s2_account"."ledger_line"("ledger_account_id", "sequence_no");

-- CreateIndex
CREATE UNIQUE INDEX "fund_hold_payment_ref_key" ON "s2_account"."fund_hold"("payment_ref");

-- CreateIndex
CREATE UNIQUE INDEX "fund_hold_ledger_transaction_id_key" ON "s2_account"."fund_hold"("ledger_transaction_id");

-- CreateIndex
CREATE INDEX "fund_hold_wallet_id_status_idx" ON "s2_account"."fund_hold"("wallet_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hold_release_hold_id_key" ON "s2_account"."hold_release"("hold_id");

-- CreateIndex
CREATE UNIQUE INDEX "hold_release_refund_id_key" ON "s2_account"."hold_release"("refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "hold_release_ledger_transaction_id_key" ON "s2_account"."hold_release"("ledger_transaction_id");

-- CreateIndex
CREATE INDEX "hold_release_payment_ref_idx" ON "s2_account"."hold_release"("payment_ref");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_payment_ref_key" ON "s2_account"."settlement"("payment_ref");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_hold_id_key" ON "s2_account"."settlement"("hold_id");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_ledger_transaction_id_key" ON "s2_account"."settlement"("ledger_transaction_id");

-- CreateIndex
CREATE INDEX "settlement_settlement_record_id_idx" ON "s2_account"."settlement"("settlement_record_id");

-- CreateIndex
CREATE INDEX "audit_record_payment_ref_occurred_at_idx" ON "s2_account"."audit_record"("payment_ref", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_record_actor_type_actor_id_occurred_at_idx" ON "s2_account"."audit_record"("actor_type", "actor_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_record_retention_until_idx" ON "s2_account"."audit_record"("retention_until");

-- AddForeignKey
ALTER TABLE "s2_account"."account_block" ADD CONSTRAINT "account_block_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "s2_account"."customer"("customer_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."account_block" ADD CONSTRAINT "account_block_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "s2_account"."agent"("agent_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."account_block" ADD CONSTRAINT "account_block_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."account_block" ADD CONSTRAINT "account_block_created_by_staff_id_fkey" FOREIGN KEY ("created_by_staff_id") REFERENCES "s2_account"."staff_user"("staff_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."wallet" ADD CONSTRAINT "wallet_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "s2_account"."customer"("customer_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."wallet" ADD CONSTRAINT "wallet_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "s2_account"."agent"("agent_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."wallet_balance_projection" ADD CONSTRAINT "wallet_balance_projection_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "s2_account"."wallet"("wallet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."ledger_account" ADD CONSTRAINT "ledger_account_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "s2_account"."wallet"("wallet_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."ledger_transaction" ADD CONSTRAINT "ledger_transaction_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."ledger_transaction" ADD CONSTRAINT "ledger_transaction_reversal_of_fkey" FOREIGN KEY ("reversal_of") REFERENCES "s2_account"."ledger_transaction"("transaction_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."ledger_line" ADD CONSTRAINT "ledger_line_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "s2_account"."ledger_transaction"("transaction_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."ledger_line" ADD CONSTRAINT "ledger_line_ledger_account_id_fkey" FOREIGN KEY ("ledger_account_id") REFERENCES "s2_account"."ledger_account"("ledger_account_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."ledger_line" ADD CONSTRAINT "ledger_line_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."fund_hold" ADD CONSTRAINT "fund_hold_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "s2_account"."wallet"("wallet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."fund_hold" ADD CONSTRAINT "fund_hold_ledger_transaction_id_fkey" FOREIGN KEY ("ledger_transaction_id") REFERENCES "s2_account"."ledger_transaction"("transaction_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."fund_hold" ADD CONSTRAINT "fund_hold_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."hold_release" ADD CONSTRAINT "hold_release_hold_id_fkey" FOREIGN KEY ("hold_id") REFERENCES "s2_account"."fund_hold"("hold_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."hold_release" ADD CONSTRAINT "hold_release_ledger_transaction_id_fkey" FOREIGN KEY ("ledger_transaction_id") REFERENCES "s2_account"."ledger_transaction"("transaction_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."hold_release" ADD CONSTRAINT "hold_release_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."settlement" ADD CONSTRAINT "settlement_hold_id_fkey" FOREIGN KEY ("hold_id") REFERENCES "s2_account"."fund_hold"("hold_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."settlement" ADD CONSTRAINT "settlement_ledger_transaction_id_fkey" FOREIGN KEY ("ledger_transaction_id") REFERENCES "s2_account"."ledger_transaction"("transaction_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."settlement" ADD CONSTRAINT "settlement_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE SET NULL ON UPDATE CASCADE;

