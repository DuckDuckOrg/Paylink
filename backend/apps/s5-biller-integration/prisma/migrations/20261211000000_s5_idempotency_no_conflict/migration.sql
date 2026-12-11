-- Remove the CONFLICT idempotency status: a key reused with a different
-- payload hash returns 409 and stores no conflict row.
DELETE FROM "s5_biller"."idempotency_record" WHERE "status" = 'CONFLICT';

ALTER TYPE "s5_biller"."IdempotencyStatus" RENAME TO "IdempotencyStatus_old";
CREATE TYPE "s5_biller"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED');
ALTER TABLE "s5_biller"."idempotency_record"
  ALTER COLUMN "status" TYPE "s5_biller"."IdempotencyStatus"
  USING ("status"::text::"s5_biller"."IdempotencyStatus");
DROP TYPE "s5_biller"."IdempotencyStatus_old";
