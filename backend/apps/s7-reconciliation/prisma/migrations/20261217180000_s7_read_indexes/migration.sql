-- CreateIndex
CREATE INDEX "reconciliation_run_started_at_run_id_idx" ON "s7_recon"."reconciliation_run"("started_at", "run_id");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancy_detected_at_discrepancy_id_idx" ON "s7_recon"."reconciliation_discrepancy"("detected_at", "discrepancy_id");

-- CreateIndex
CREATE INDEX "reconciliation_discrepancy_run_id_detected_at_discrepancy_id_idx" ON "s7_recon"."reconciliation_discrepancy"("run_id", "detected_at", "discrepancy_id");

-- CreateIndex
CREATE INDEX "recon_projection_aggregate_type_occurred_at_idx" ON "s7_recon"."recon_projection"("aggregate_type", "occurred_at");
