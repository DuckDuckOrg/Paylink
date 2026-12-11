CREATE TYPE "s1_access"."ActorType" AS ENUM ('CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM');

CREATE TABLE "s1_access"."audit_record" (
    "audit_id" UUID NOT NULL,
    "actor_type" "s1_access"."ActorType" NOT NULL,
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

CREATE INDEX "audit_record_payment_ref_occurred_at_idx" ON "s1_access"."audit_record"("payment_ref", "occurred_at");
CREATE INDEX "audit_record_actor_type_actor_id_occurred_at_idx" ON "s1_access"."audit_record"("actor_type", "actor_id", "occurred_at");
CREATE INDEX "audit_record_retention_until_idx" ON "s1_access"."audit_record"("retention_until");
