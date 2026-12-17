-- F4: staff authorization roles are append-only facts owned by S2.
-- The application role cannot update the role column or delete staff rows;
-- the scoped writer acts only through the definer function below.

-- Roles are cluster-wide, so replaying this migration (shadow database, fresh
-- test database) must not fail on roles created by an earlier run.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'paylink_s2_app') THEN
        CREATE ROLE paylink_s2_app NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'paylink_s2_role_writer') THEN
        CREATE ROLE paylink_s2_role_writer NOLOGIN;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA "s2_account" TO paylink_s2_app, paylink_s2_role_writer;

CREATE TABLE "s2_account"."staff_role_change" (
    "change_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "previous_role" "s2_account"."StaffRole" NOT NULL,
    "new_role" "s2_account"."StaffRole" NOT NULL,
    "changed_by_staff_id" UUID NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retention_until" TIMESTAMP(3) NOT NULL,
    "audit_id" UUID NOT NULL,

    CONSTRAINT "staff_role_change_pkey" PRIMARY KEY ("change_id"),
    CONSTRAINT "staff_role_change_audit_id_key" UNIQUE ("audit_id"),
    CONSTRAINT "staff_role_change_staff_id_fkey"
        FOREIGN KEY ("staff_id") REFERENCES "s2_account"."staff_user"("staff_id") ON DELETE RESTRICT,
    CONSTRAINT "staff_role_change_changed_by_staff_id_fkey"
        FOREIGN KEY ("changed_by_staff_id") REFERENCES "s2_account"."staff_user"("staff_id") ON DELETE RESTRICT,
    CONSTRAINT "staff_role_change_audit_id_fkey"
        FOREIGN KEY ("audit_id") REFERENCES "s2_account"."audit_record"("audit_id") ON DELETE RESTRICT
);

CREATE INDEX "staff_role_change_staff_id_occurred_at_idx"
    ON "s2_account"."staff_role_change"("staff_id", "occurred_at");
CREATE INDEX "staff_role_change_retention_until_idx"
    ON "s2_account"."staff_role_change"("retention_until");

CREATE OR REPLACE FUNCTION "s2_account"."guard_staff_role_change_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'staff_role_change is append-only'
        USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "staff_role_change_append_only"
    BEFORE UPDATE OR DELETE ON "s2_account"."staff_role_change"
    FOR EACH ROW EXECUTE FUNCTION "s2_account"."guard_staff_role_change_append_only"();

CREATE TRIGGER "staff_role_change_no_truncate"
    BEFORE TRUNCATE ON "s2_account"."staff_role_change"
    FOR STATEMENT EXECUTE FUNCTION "s2_account"."guard_staff_role_change_append_only"();

CREATE OR REPLACE FUNCTION "s2_account"."guard_staff_role_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'staff_user rows cannot be deleted; disable the staff account instead'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NEW."role" IS DISTINCT FROM OLD."role"
       AND current_user <> 'paylink_s2_role_writer' THEN
        RAISE EXCEPTION 'role is immutable; use s2_account.apply_staff_role_change'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "staff_user_role_immutable"
    BEFORE UPDATE OF "role" OR DELETE ON "s2_account"."staff_user"
    FOR EACH ROW EXECUTE FUNCTION "s2_account"."guard_staff_role_immutable"();

CREATE OR REPLACE FUNCTION "s2_account"."apply_staff_role_change"(
    p_staff_id UUID,
    p_new_role "s2_account"."StaffRole",
    p_changed_by_staff_id UUID,
    p_actor_label VARCHAR(80),
    p_reason VARCHAR(255)
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = "s2_account", pg_temp
AS $$
DECLARE
    v_previous_role "s2_account"."StaffRole";
    v_audit_id UUID;
    v_change_id UUID;
    v_now TIMESTAMP(3) := clock_timestamp()::timestamp(3);
BEGIN
    SELECT "role" INTO v_previous_role
    FROM "s2_account"."staff_user"
    WHERE "staff_id" = p_staff_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'staff user % does not exist', p_staff_id
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_previous_role = p_new_role THEN
        RAISE EXCEPTION 'staff % already has role %', p_staff_id, p_new_role
            USING ERRCODE = 'check_violation';
    END IF;

    v_audit_id := gen_random_uuid();
    INSERT INTO "s2_account"."audit_record" (
        "audit_id", "actor_type", "actor_id", "actor_label", "action",
        "entity_type", "entity_id", "payment_ref", "reason",
        "occurred_at", "retention_until"
    ) VALUES (
        v_audit_id, 'STAFF', p_changed_by_staff_id, p_actor_label, 'ROLE_CHANGED',
        'StaffUser', p_staff_id::text, NULL, p_reason,
        v_now, v_now + INTERVAL '7 years'
    );

    v_change_id := gen_random_uuid();
    INSERT INTO "s2_account"."staff_role_change" (
        "change_id", "staff_id", "previous_role", "new_role",
        "changed_by_staff_id", "reason", "occurred_at", "retention_until", "audit_id"
    ) VALUES (
        v_change_id, p_staff_id, v_previous_role, p_new_role,
        p_changed_by_staff_id, p_reason, v_now, v_now + INTERVAL '7 years', v_audit_id
    );

    UPDATE "s2_account"."staff_user"
    SET "role" = p_new_role
    WHERE "staff_id" = p_staff_id;

    RETURN v_change_id;
END;
$$;

ALTER FUNCTION "s2_account"."apply_staff_role_change"(
    UUID, "s2_account"."StaffRole", UUID, VARCHAR(80), VARCHAR(255)
) OWNER TO paylink_s2_role_writer;

-- No direct role write or delete is granted to the application role.
REVOKE ALL ON "s2_account"."staff_user" FROM paylink_s2_app;
REVOKE ALL ON "s2_account"."staff_role_change" FROM paylink_s2_app;
GRANT SELECT ("staff_id", "email", "full_name", "account_status", "created_at")
    ON "s2_account"."staff_user" TO paylink_s2_app;
GRANT SELECT ("role") ON "s2_account"."staff_user" TO paylink_s2_app;
GRANT SELECT ON "s2_account"."staff_role_change" TO paylink_s2_app;
REVOKE ALL ON FUNCTION "s2_account"."apply_staff_role_change"(
    UUID, "s2_account"."StaffRole", UUID, VARCHAR(80), VARCHAR(255)
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "s2_account"."apply_staff_role_change"(
    UUID, "s2_account"."StaffRole", UUID, VARCHAR(80), VARCHAR(255)
) TO paylink_s2_app;

-- Only the scoped writer may supply rows to the definer function.
GRANT SELECT ON "s2_account"."staff_user" TO paylink_s2_role_writer;
GRANT UPDATE ("role") ON "s2_account"."staff_user" TO paylink_s2_role_writer;
GRANT SELECT, INSERT ON "s2_account"."staff_role_change" TO paylink_s2_role_writer;
GRANT SELECT, INSERT ON "s2_account"."audit_record" TO paylink_s2_role_writer;
