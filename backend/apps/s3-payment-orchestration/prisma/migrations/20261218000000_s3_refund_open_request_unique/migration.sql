-- Prisma cannot express a partial unique index, so this is raw SQL.
-- One open refund request per payment is a money-path invariant: the T15
-- compare-and-set already serializes, and this index is the database backstop.
-- Do not drop it; `docs/design/er.puml` documents it.
CREATE UNIQUE INDEX "refund_request_payment_ref_requested_key"
  ON "s3_payment"."refund_request" ("payment_ref")
  WHERE "status" = 'REQUESTED';
