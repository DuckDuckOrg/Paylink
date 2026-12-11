-- Remove the CONFLICT idempotency status: a key reused with a different
-- payload hash returns 409 and stores no conflict row.
DELETE FROM "s3_payment"."idempotency_record" WHERE "status" = 'CONFLICT';

ALTER TYPE "s3_payment"."IdempotencyStatus" RENAME TO "IdempotencyStatus_old";
CREATE TYPE "s3_payment"."IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED');
ALTER TABLE "s3_payment"."idempotency_record"
  ALTER COLUMN "status" TYPE "s3_payment"."IdempotencyStatus"
  USING ("status"::text::"s3_payment"."IdempotencyStatus");
DROP TYPE "s3_payment"."IdempotencyStatus_old";
