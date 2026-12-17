-- CreateEnum
CREATE TYPE "s2_account"."RegistrationAttemptStatus" AS ENUM ('PENDING_S1', 'S2_COMMITTED', 'FAILED_FINAL');

-- CreateTable
CREATE TABLE "s2_account"."registration_attempt" (
    "attempt_id" UUID NOT NULL,
    "normalized_phone" VARCHAR(20) NOT NULL,
    "provisioning_key_ciphertext" TEXT NOT NULL,
    "provisioning_key_version" VARCHAR(16) NOT NULL,
    "kid" VARCHAR(64) NOT NULL,
    "status" "s2_account"."RegistrationAttemptStatus" NOT NULL,
    "s1_actor_id" UUID,
    "last_error_code" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "retention_until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registration_attempt_pkey" PRIMARY KEY ("attempt_id")
);

-- CreateTable
CREATE TABLE "s2_account"."verification_evidence_use" (
    "evidence_hash" CHAR(64) NOT NULL,
    "customer_id" UUID NOT NULL,
    "audit_id" UUID NOT NULL,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_evidence_use_pkey" PRIMARY KEY ("evidence_hash")
);

-- CreateIndex
CREATE UNIQUE INDEX "registration_attempt_normalized_phone_key" ON "s2_account"."registration_attempt"("normalized_phone");

-- CreateIndex
CREATE INDEX "registration_attempt_status_created_at_idx" ON "s2_account"."registration_attempt"("status", "created_at");

-- CreateIndex
CREATE INDEX "verification_evidence_use_customer_id_idx" ON "s2_account"."verification_evidence_use"("customer_id");

-- AddForeignKey
ALTER TABLE "s2_account"."verification_evidence_use" ADD CONSTRAINT "verification_evidence_use_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "s2_account"."customer"("customer_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s2_account"."verification_evidence_use" ADD CONSTRAINT "verification_evidence_use_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE RESTRICT ON UPDATE CASCADE;
