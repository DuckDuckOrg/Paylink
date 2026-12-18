import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery } from '../api';
import {
  DISCREPANCY_STATUSES,
  DISCREPANCY_TYPES,
  RECON_RUN_STATUSES,
  type DiscrepancyStatus,
  type DiscrepancyType,
  type PageResponse,
  type ReconRunStatus,
  type ReconciliationDiscrepancy,
  type ReconciliationReport,
  type ReconciliationReportDetail,
} from '../types';
import { Badge, JsonDetails, StatusAlert, formatTime, useApiAction } from './Ui';

export function ReconSection() {
  const [reports, setReports] = useState<ReconciliationReport[]>([]);
  const [reportsCursor, setReportsCursor] = useState<string | null>(null);
  const [reportDate, setReportDate] = useState('');
  const [reportBillerId, setReportBillerId] = useState('');
  const [reportStatus, setReportStatus] = useState<ReconRunStatus | ''>('');
  const [selectedReport, setSelectedReport] = useState<ReconciliationReportDetail | null>(null);
  const [runIdInput, setRunIdInput] = useState('');

  const [discrepancies, setDiscrepancies] = useState<ReconciliationDiscrepancy[]>([]);
  const [discCursor, setDiscCursor] = useState<string | null>(null);
  const [discRunId, setDiscRunId] = useState('');
  const [discStatus, setDiscStatus] = useState<DiscrepancyStatus | ''>('');
  const [discType, setDiscType] = useState<DiscrepancyType | ''>('');
  const [discPaymentRef, setDiscPaymentRef] = useState('');

  const { data, error, success, loading, run } = useApiAction();

  const loadReports = useCallback(
    async (cursor?: string | null) => {
      const qs = buildQuery({
        businessDate: reportDate,
        billerId: reportBillerId,
        status: reportStatus,
        limit: 25,
        cursor,
      });
      const page = await api<PageResponse<ReconciliationReport>>(`/reconciliation/reports${qs}`);
      setReports((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setReportsCursor(page.nextCursor);
      return page;
    },
    [reportDate, reportBillerId, reportStatus],
  );

  const loadDiscrepancies = useCallback(
    async (cursor?: string | null) => {
      const qs = buildQuery({
        runId: discRunId,
        status: discStatus,
        type: discType,
        paymentRef: discPaymentRef,
        limit: 25,
        cursor,
      });
      const page = await api<PageResponse<ReconciliationDiscrepancy>>(
        `/reconciliation/discrepancies${qs}`,
      );
      setDiscrepancies((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setDiscCursor(page.nextCursor);
      return page;
    },
    [discRunId, discStatus, discType, discPaymentRef],
  );

  const loadReportDetail = async (id: string) => {
    setRunIdInput(id);
    const detail = await api<ReconciliationReportDetail>(
      `/reconciliation/reports/${encodeURIComponent(id)}`,
    );
    setSelectedReport(detail);
    return detail;
  };

  useEffect(() => {
    void run(async () => {
      const [r, d] = await Promise.all([loadReports(), loadDiscrepancies()]);
      return { reports: r, discrepancies: d };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <h2>Reconciliation Reports</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(() => loadReports(), 'Reports refreshed')}
          >
            Refresh Reports
          </button>
        </div>

        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => loadReports());
          }}
        >
          <label>
            Business Date
            <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
          </label>
          <label>
            Biller ID
            <input
              value={reportBillerId}
              onChange={(e) => setReportBillerId(e.target.value)}
              placeholder="UUID"
            />
          </label>
          <label>
            Status
            <select
              value={reportStatus}
              onChange={(e) => setReportStatus(e.target.value as ReconRunStatus | '')}
            >
              <option value="">All</option>
              {RECON_RUN_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-primary" disabled={loading}>
            Filter Reports
          </button>
        </form>

        {reports.length === 0 ? (
          <p className="hint">No reconciliation reports found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Run #</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Total EGP</th>
                  <th>Discrepancies</th>
                  <th>Generated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr
                    key={r.runId}
                    className={selectedReport?.runId === r.runId ? 'row-selected' : undefined}
                  >
                    <td>{r.runNo}</td>
                    <td>{r.businessDate}</td>
                    <td>
                      <Badge value={r.status} />
                    </td>
                    <td className="mono">{r.settlementTotalEgp}</td>
                    <td>{r.discrepancyCount}</td>
                    <td>{formatTime(r.generatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={loading}
                        onClick={() => void run(() => loadReportDetail(r.runId))}
                      >
                        Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportsCursor ? (
          <button
            type="button"
            className="btn-ghost"
            disabled={loading}
            onClick={() => void run(() => loadReports(reportsCursor))}
          >
            Load more reports
          </button>
        ) : null}

        <form
          className="form-row"
          style={{ marginTop: '0.75rem' }}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => loadReportDetail(runIdInput));
          }}
        >
          <label className="grow">
            Inspect Report by Run ID (UUID)
            <input
              value={runIdInput}
              onChange={(e) => setRunIdInput(e.target.value)}
              placeholder="Run UUID"
              required
            />
          </label>
          <button type="submit" className="btn-secondary" disabled={loading}>
            Fetch Report Detail
          </button>
        </form>

        {selectedReport ? (
          <div className="sub-card">
            <h3>
              Run #{selectedReport.runNo} ({selectedReport.businessDate})
            </h3>
            <div className="kv-grid">
              <div>
                <span className="kv-label">Run ID</span>
                <code className="mono">{selectedReport.runId}</code>
              </div>
              <div>
                <span className="kv-label">Biller ID</span>
                <code className="mono">{selectedReport.billerId}</code>
              </div>
              <div>
                <span className="kv-label">Settlement Total</span>
                <span className="mono">{selectedReport.settlementTotalEgp} EGP</span>
              </div>
              <div>
                <span className="kv-label">Status</span>
                <Badge value={selectedReport.status} />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <section className="card">
        <div className="card-header">
          <h2>Reconciliation Discrepancies</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(() => loadDiscrepancies(), 'Discrepancies refreshed')}
          >
            Refresh
          </button>
        </div>

        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => loadDiscrepancies());
          }}
        >
          <label>
            Run ID
            <input
              value={discRunId}
              onChange={(e) => setDiscRunId(e.target.value)}
              placeholder="Run UUID"
            />
          </label>
          <label>
            Status
            <select
              value={discStatus}
              onChange={(e) => setDiscStatus(e.target.value as DiscrepancyStatus | '')}
            >
              <option value="">All</option>
              {DISCREPANCY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select
              value={discType}
              onChange={(e) => setDiscType(e.target.value as DiscrepancyType | '')}
            >
              <option value="">All</option>
              {DISCREPANCY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            Payment Ref
            <input
              value={discPaymentRef}
              onChange={(e) => setDiscPaymentRef(e.target.value)}
              placeholder="PL-..."
            />
          </label>
          <button type="submit" className="btn-primary" disabled={loading}>
            Filter Discrepancies
          </button>
        </form>

        {discrepancies.length === 0 ? (
          <p className="hint">No discrepancies found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Discrepancy ID</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Payment Ref</th>
                  <th>Detected</th>
                </tr>
              </thead>
              <tbody>
                {discrepancies.map((d) => (
                  <tr key={d.discrepancyId}>
                    <td className="mono">{d.discrepancyId}</td>
                    <td>{d.discrepancyType}</td>
                    <td>
                      <Badge value={d.status} />
                    </td>
                    <td className="mono">{d.paymentRef ?? '—'}</td>
                    <td>{formatTime(d.detectedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {discCursor ? (
          <button
            type="button"
            className="btn-ghost"
            disabled={loading}
            onClick={() => void run(() => loadDiscrepancies(discCursor))}
          >
            Load more discrepancies
          </button>
        ) : null}
      </section>

      <JsonDetails data={data} />
    </div>
  );
}
