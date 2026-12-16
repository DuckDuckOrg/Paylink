-- Rejected inbound events. No payload column: OTP values must not be retained.
CREATE TABLE "s6_notification"."dead_letter_event" (
    "dead_letter_id" UUID NOT NULL,
    "consumer" VARCHAR(80) NOT NULL,
    "topic" VARCHAR(120) NOT NULL,
    "message_key" VARCHAR(120),
    "event_id" UUID,
    "reason" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dead_letter_event_pkey" PRIMARY KEY ("dead_letter_id")
);

CREATE INDEX "dead_letter_event_consumer_created_at_idx" ON "s6_notification"."dead_letter_event"("consumer", "created_at");
