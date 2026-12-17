-- The documented Idempotency-Key contract is 8-128 characters
-- (docs/api/openapi.yaml, S4-FRAUD-02). The column was 120, so a 121-128
-- character key passed DTO validation and failed on insert.
ALTER TABLE "s4_fraud"."idempotency_record"
  ALTER COLUMN "idempotency_key" SET DATA TYPE VARCHAR(128);
