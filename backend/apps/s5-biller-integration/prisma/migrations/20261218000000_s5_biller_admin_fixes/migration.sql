-- Widen columns to match documented contracts.
ALTER TABLE "s5_biller"."biller" ALTER COLUMN "adapter_key" SET DATA TYPE VARCHAR(64);
ALTER TABLE "s5_biller"."idempotency_record" ALTER COLUMN "idempotency_key" SET DATA TYPE VARCHAR(128);