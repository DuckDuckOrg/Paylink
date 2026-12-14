CREATE TYPE "s1_access"."OtpPurpose" AS ENUM ('LOGIN', 'STEP_UP');
CREATE TYPE "s1_access"."OtpChannel" AS ENUM ('SMS', 'PUSH');

CREATE TABLE "s1_access"."auth_otp_challenge" (
    "challenge_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "purpose" "s1_access"."OtpPurpose" NOT NULL,
    "action" VARCHAR(40),
    "session_id" UUID,
    "otp_hash" VARCHAR(64) NOT NULL,
    "channel" "s1_access"."OtpChannel" NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_otp_challenge_pkey" PRIMARY KEY ("challenge_id")
);

CREATE TABLE "s1_access"."auth_refresh_token" (
    "token_hash" VARCHAR(64) NOT NULL,
    "family_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "access_token" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "replaced_by" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_refresh_token_pkey" PRIMARY KEY ("token_hash")
);

CREATE TABLE "s1_access"."auth_step_up_token" (
    "token_hash" VARCHAR(64) NOT NULL,
    "actor_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_step_up_token_pkey" PRIMARY KEY ("token_hash")
);

CREATE INDEX "auth_otp_challenge_actor_id_purpose_action_idx" ON "s1_access"."auth_otp_challenge"("actor_id", "purpose", "action");
CREATE INDEX "auth_otp_challenge_session_id_action_idx" ON "s1_access"."auth_otp_challenge"("session_id", "action");
CREATE INDEX "auth_otp_challenge_expires_at_idx" ON "s1_access"."auth_otp_challenge"("expires_at");
CREATE INDEX "auth_refresh_token_family_id_idx" ON "s1_access"."auth_refresh_token"("family_id");
CREATE INDEX "auth_refresh_token_actor_id_session_id_idx" ON "s1_access"."auth_refresh_token"("actor_id", "session_id");
CREATE INDEX "auth_refresh_token_expires_at_idx" ON "s1_access"."auth_refresh_token"("expires_at");
CREATE INDEX "auth_step_up_token_actor_id_session_id_action_idx" ON "s1_access"."auth_step_up_token"("actor_id", "session_id", "action");
CREATE INDEX "auth_step_up_token_expires_at_idx" ON "s1_access"."auth_step_up_token"("expires_at");
