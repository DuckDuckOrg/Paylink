-- Audit search orders by (occurred_at, audit_id); a 7-year table must not
-- scan and sort the whole range.
CREATE INDEX "audit_record_occurred_at_audit_id_idx"
  ON "s2_account"."audit_record"("occurred_at", "audit_id");
