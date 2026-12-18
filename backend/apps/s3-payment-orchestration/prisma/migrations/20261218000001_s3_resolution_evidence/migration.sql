-- Support evidence is up to 500 characters, while history/audit reason columns
-- are VARCHAR(255). The full text lives on the payment; the short columns keep
-- a prefix. Forward-only: no default, no backfill.
ALTER TABLE "s3_payment"."payment" ADD COLUMN "resolution_evidence" TEXT;
