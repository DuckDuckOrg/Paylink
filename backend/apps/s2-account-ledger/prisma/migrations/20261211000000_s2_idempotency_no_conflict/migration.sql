-- Remove the CONFLICT idempotency status: a key reused with a different
-- payload hash returns 409 and stores no conflict row.
DELETE FROM "s2_account"."idempotency_record" WHERE "status" = 'CONFLICT';

ALTER TYPE "s2_account"."IdempotencyStatus" RENAME TO "IdempotencyStatus_old";
CREATE TYPE "s2_account"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED');
ALTER TABLE "s2_account"."idempotency_record"
  ALTER COLUMN "status" TYPE "s2_account"."IdempotencyStatus"
  USING ("status"::text::"s2_account"."IdempotencyStatus");
DROP TYPE "s2_account"."IdempotencyStatus_old";
