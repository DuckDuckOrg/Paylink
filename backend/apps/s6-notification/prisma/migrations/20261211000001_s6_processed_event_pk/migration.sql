-- Deduplicate per (event_id, consumer), so two consumers in one service
-- cannot suppress each other.
ALTER TABLE "s6_notification"."processed_event" DROP CONSTRAINT "processed_event_pkey";
ALTER TABLE "s6_notification"."processed_event" ADD CONSTRAINT "processed_event_pkey" PRIMARY KEY ("event_id", "consumer");
