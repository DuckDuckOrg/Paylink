-- S1 stores the registration saga's keyed provisioning key on the identity so
-- a replay with a different payload is rejected instead of silently reusing an
-- existing Better Auth user.
ALTER TABLE "s1_access"."user" ADD COLUMN "provisioning_key" VARCHAR(200);
