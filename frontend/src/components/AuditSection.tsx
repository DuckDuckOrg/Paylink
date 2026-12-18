import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery } from '../api';
import type { ActorType, AuditRecord, PageResponse } from '../types';
import { JsonDetails, StatusAlert, formatTime, useApiAction } from './Ui';

const ACTOR_TYPES: readonly ActorType[] = ['CUSTOMER', 'AGENT', 'STAFF', 'SYSTEM'];

export function AuditSection() {
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const [actorType, setActorType] = useState<ActorType | ''>('');
  const [actorId, setActorId] = useState('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
  const [paymentRef, setPaymentRef] = useState('');

  const [auditIdInput, setAuditIdInput] = useState('');
  const [selected, setSelected] = useState<AuditRecord | null>(null);

  const { data, error, success, loading, run } = useApiAction();

  const search = useCallback(
    async (cursor?: string | null) => {
      const qs = buildQuery({
        actorType,
        actorId,
        action,
        entityType,
        entityId,
        paymentRef,
        limit: 25,
        cursor,
      });
      const page = await api<PageResponse<AuditRecord>>(`/audit-records${qs}`);
      setRecords((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      return page;
    },
    [actorType, actorId, action, entityType, entityId, paymentRef],
  );

  const inspectRecord = async (id: string) => {
    setAuditIdInput(id);
    const rec = await api<AuditRecord>(`/audit-records/${encodeURIComponent(id)}`);
    setSelected(rec);
    return rec;
  };

  useEffect(() => {
    void run(() => search());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <h2>Audit Trail</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(() => search(), 'Audit records refreshed')}
          >
            Refresh
          </button>
        </div>

        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => search());
          }}
        >
          <label>
            Actor Type
            <select
              value={actorType}
              onChange={(e) => setActorType(e.target.value as ActorType | '')}
            >
              <option value="">All</option>
              {ACTOR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            Actor ID
            <input
              value={actorId}
              onChange={(e) => setActorId(e.target.value)}
              placeholder="UUID"
            />
          </label>
          <label>
            Action
            <input
              value={action}
              onChange={(e) => setAction(e.target.value)}
              placeholder="e.g. WALLET_TOPUP"
            />
          </label>
          <label>
            Entity Type
            <input
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
              placeholder="e.g. CUSTOMER"
            />
          </label>
          <label>
            Entity ID
            <input
              value={entityId}
              onChange={(e) => setEntityId(e.target.value)}
              placeholder="Entity ID"
            />
          </label>
          <label>
            Payment Ref
            <input
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              placeholder="PL-..."
            />
          </label>
          <button type="submit" className="btn-primary" disabled={loading}>
            Search Audit
          </button>
        </form>

        {records.length === 0 ? (
          <p className="hint">No audit records match the filters.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Payment Ref</th>
                  <th>Reason</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr
                    key={r.auditId}
                    className={selected?.auditId === r.auditId ? 'row-selected' : undefined}
                  >
                    <td>{formatTime(r.occurredAt)}</td>
                    <td>{r.actorLabel}</td>
                    <td className="mono">{r.action}</td>
                    <td className="mono">
                      {r.entityType}: {r.entityId}
                    </td>
                    <td className="mono">{r.paymentRef ?? '—'}</td>
                    <td>{r.reason ?? '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={loading}
                        onClick={() => void run(() => inspectRecord(r.auditId))}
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

        {nextCursor ? (
          <button
            type="button"
            className="btn-ghost"
            disabled={loading}
            onClick={() => void run(() => search(nextCursor))}
          >
            Load more records
          </button>
        ) : null}

        <form
          className="form-row"
          style={{ marginTop: '0.75rem' }}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => inspectRecord(auditIdInput));
          }}
        >
          <label className="grow">
            Inspect Audit Record by ID (UUID)
            <input
              value={auditIdInput}
              onChange={(e) => setAuditIdInput(e.target.value)}
              placeholder="Audit UUID"
              required
            />
          </label>
          <button type="submit" className="btn-secondary" disabled={loading}>
            Fetch Detail
          </button>
        </form>

        {selected ? (
          <div className="sub-card">
            <h3>Audit Record Detail</h3>
            <div className="kv-grid">
              <div>
                <span className="kv-label">Audit ID</span>
                <code className="mono">{selected.auditId}</code>
              </div>
              <div>
                <span className="kv-label">Action</span>
                <code className="mono">{selected.action}</code>
              </div>
              <div>
                <span className="kv-label">Actor</span>
                <span>
                  {selected.actorType} · {selected.actorLabel}
                </span>
              </div>
              <div>
                <span className="kv-label">Entity</span>
                <span className="mono">
                  {selected.entityType} / {selected.entityId}
                </span>
              </div>
              <div>
                <span className="kv-label">Reason</span>
                <span>{selected.reason ?? '—'}</span>
              </div>
              <div>
                <span className="kv-label">Occurred At</span>
                <span>{formatTime(selected.occurredAt)}</span>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <JsonDetails data={data} />
    </div>
  );
}
