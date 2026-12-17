-- Owner of the notification (recipient actor id) and the immutable keyset sort key.
-- owner_id stays NULL for rows created before this migration: no owner was stored,
-- so there is nothing honest to backfill.
ALTER TABLE "s6_notification"."notification_task"
  ADD COLUMN "owner_id" UUID,
  ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Matches Prisma's generated name for @@index([ownerId, createdAt, notificationId]).
CREATE INDEX "notification_task_owner_id_created_at_notification_id_idx"
  ON "s6_notification"."notification_task"("owner_id", "created_at", "notification_id");
