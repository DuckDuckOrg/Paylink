-- One row per movable route (for example `refunds`). The owner heartbeats the
-- row; a takeover increments the fencing token so a stale writer is rejected.
CREATE TABLE "s1_access"."service_lease" (
    "name" VARCHAR(40) NOT NULL,
    "owner" VARCHAR(40) NOT NULL,
    "fencing_token" BIGINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_lease_pkey" PRIMARY KEY ("name")
);
