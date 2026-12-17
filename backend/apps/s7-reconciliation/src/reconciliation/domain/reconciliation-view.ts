import type { ReconciliationDiscrepancyView } from '../repositories/reconciliation-discrepancy.repository';

/** One wire shape for a discrepancy in both the list and the report. */
export function discrepancyView(discrepancy: ReconciliationDiscrepancyView) {
  return {
    discrepancyId: discrepancy.discrepancyId,
    runId: discrepancy.runId,
    paymentRef: discrepancy.paymentRef,
    discrepancyType: discrepancy.discrepancyType,
    status: discrepancy.status,
    detectedAt: discrepancy.detectedAt.toISOString(),
    resolvedByStaffId: discrepancy.resolvedByStaffId,
    resolutionNotes: discrepancy.resolutionNotes,
  };
}
