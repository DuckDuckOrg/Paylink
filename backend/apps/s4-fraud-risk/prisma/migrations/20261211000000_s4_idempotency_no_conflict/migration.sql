-- Remove the CONFLICT idempotency status: a key reused with a different
-- payload hash returns 409 and stores no conflict row.
DELETE FROM "s4_fraud"."idempotency_record" WHERE "status" = 'CONFLICT';

ALTER TYPE "s4_fraud"."IdempotencyStatus" RENAME TO "IdempotencyStatus_old";
CREATE TYPE "s4_fraud"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED');
ALTER TABLE "s4_fraud"."idempotency_record"
  ALTER COLUMN "status" TYPE "s4_fraud"."IdempotencyStatus"
  USING ("status"::text::"s4_fraud"."IdempotencyStatus");
DROP TYPE "s4_fraud"."IdempotencyStatus_old";
