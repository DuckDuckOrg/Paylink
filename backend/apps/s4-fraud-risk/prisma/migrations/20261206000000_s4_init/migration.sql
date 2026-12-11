-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "s4_fraud";

-- CreateEnum
CREATE TYPE "s4_fraud"."VerificationTier" AS ENUM ('BASIC', 'VERIFIED');

-- CreateTable
CREATE TABLE "s4_fraud"."limit_rule" (
    "limit_rule_id" UUID NOT NULL,
    "verification_tier" "s4_fraud"."VerificationTier" NOT NULL,
    "version" INTEGER NOT NULL,
    "min_payment_egp" DECIMAL(14,2) NOT NULL,
    "max_payment_egp" DECIMAL(14,2) NOT NULL,
    "single_payment_cap_egp" DECIMAL(14,2) NOT NULL,
    "daily_allowance_egp" DECIMAL(14,2) NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "created_by_staff_id" UUID NOT NULL,

    CONSTRAINT "limit_rule_pkey" PRIMARY KEY ("limit_rule_id")
);

-- CreateTable
CREATE TABLE "s4_fraud"."daily_allowance" (
    "customer_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "limit_rule_id" UUID NOT NULL,
    "consumed_egp" DECIMAL(14,2) NOT NULL,
    "last_payment_ref" VARCHAR(40),
    "audit_id" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_allowance_pkey" PRIMARY KEY ("customer_id","business_date")
);

-- CreateIndex
CREATE UNIQUE INDEX "limit_rule_verification_tier_version_key" ON "s4_fraud"."limit_rule"("verification_tier", "version");

-- CreateIndex
CREATE INDEX "daily_allowance_limit_rule_id_idx" ON "s4_fraud"."daily_allowance"("limit_rule_id");

-- AddForeignKey
ALTER TABLE "s4_fraud"."daily_allowance" ADD CONSTRAINT "daily_allowance_limit_rule_id_fkey" FOREIGN KEY ("limit_rule_id") REFERENCES "s4_fraud"."limit_rule"("limit_rule_id") ON DELETE RESTRICT ON UPDATE CASCADE;

