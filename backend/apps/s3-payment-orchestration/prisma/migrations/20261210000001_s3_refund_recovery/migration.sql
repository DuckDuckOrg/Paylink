-- Recovery buffer: a REQUESTED intent is resumed by the worker. The attempt
-- counter and next-attempt time bound retries; the intent is never deleted.
ALTER TABLE "s3_payment"."refund_request"
    ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "next_attempt_at" TIMESTAMP(3),
    ADD COLUMN "last_error" VARCHAR(255);

CREATE INDEX "refund_request_status_next_attempt_at_idx"
    ON "s3_payment"."refund_request"("status", "next_attempt_at");
