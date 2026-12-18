import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery, idempotencyKey } from '../api';
import {
  PAYMENT_STATES,
  type Biller,
  type CustomerSummary,
  type PageResponse,
  type PaymentDetail,
  type PaymentHistoryItem,
  type PaymentState,
  type PaymentView,
  type Principal,
  type RefundRequestView,
} from '../types';
import {
  Badge,
  CopyValue,
  EntityPicker,
  JsonDetails,
  StatusAlert,
  formatTime,
  friendlyLabel,
  useApiAction,
  type PickerOption,
} from './Ui';

export function PaymentsSection({
  principal,
  initialPaymentRef,
}: {
  principal: Principal;
  initialPaymentRef?: string | null;
}) {
  const canRefund = principal.actorType === 'CUSTOMER' || principal.actorType === 'AGENT';
  const isSupport = principal.actorType === 'STAFF' && principal.role === 'SUPPORT';

  const [items, setItems] = useState<PaymentView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [filterRef, setFilterRef] = useState('');
  const [filterState, setFilterState] = useState<PaymentState | ''>('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterBillerId, setFilterBillerId] = useState('');
  const [filterLimit, setFilterLimit] = useState('25');

  const [selectedRef, setSelectedRef] = useState(initialPaymentRef ?? '');
  const [detail, setDetail] = useState<PaymentDetail | null>(null);
  const [history, setHistory] = useState<PaymentHistoryItem[]>([]);
  const [refundReason, setRefundReason] = useState('Biller confirmed the bill was already paid.');
  const [customerOptions, setCustomerOptions] = useState<PickerOption[]>([]);
  const [billerOptions, setBillerOptions] = useState<PickerOption[]>([]);

  const { data, error, success, loading, run } = useApiAction();

  const searchCustomers = useCallback(async (q: string) => {
    const page = await api<PageResponse<CustomerSummary>>(
      `/customers${buildQuery({ q, limit: 20 })}`,
    );
    setCustomerOptions(
      page.items.map((customer) => ({
        value: customer.customerId,
        label: `${customer.fullName} (${customer.phoneMasked})`,
      })),
    );
  }, []);

  useEffect(() => {
    if (isSupport) return;
    void api<PageResponse<Biller>>('/billers?limit=100')
      .then((page) =>
        setBillerOptions(
          page.items.map((biller) => ({
            value: biller.billerId,
            label: `${biller.name} (${biller.code})`,
          })),
        ),
      )
      .catch(() => setBillerOptions([]));
  }, [isSupport]);

  const search = useCallback(
    async (cursor?: string | null) => {
      const qs = buildQuery({
        paymentRef: filterRef,
        state: filterState,
        customerId: isSupport ? filterCustomerId : undefined,
        billerId: filterBillerId,
        limit: filterLimit,
        cursor,
      });
      const page = await api<PageResponse<PaymentView>>(`/payments${qs}`);
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      return page;
    },
    [filterRef, filterState, isSupport, filterCustomerId, filterBillerId, filterLimit],
  );

  const inspectPayment = useCallback(async (paymentRef: string) => {
    setSelectedRef(paymentRef);
    const [d, h] = await Promise.all([
      api<PaymentDetail>(`/payments/${encodeURIComponent(paymentRef)}`),
      api<{ paymentRef: string; items: PaymentHistoryItem[] }>(
        `/payments/${encodeURIComponent(paymentRef)}/history`,
      ),
    ]);
    setDetail(d);
    setHistory(h.items);
    return { detail: d, history: h };
  }, []);

  useEffect(() => {
    void run(async () => {
      const page = await search();
      if (initialPaymentRef) {
        await inspectPayment(initialPaymentRef);
      } else if (page.items[0] && !selectedRef) {
        await inspectPayment(page.items[0].paymentRef);
      }
      return page;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPaymentRef]);

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <h2>Payments</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(() => search(), 'Payments refreshed')}
          >
            Refresh List
          </button>
        </div>

        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => search());
          }}
        >
          <label>
            Payment Ref
            <input
              value={filterRef}
              onChange={(e) => setFilterRef(e.target.value)}
              placeholder="PL-2026-..."
            />
          </label>
          <label>
            State
            <select
              value={filterState}
              onChange={(e) => setFilterState(e.target.value as PaymentState | '')}
            >
              <option value="">All states</option>
              {PAYMENT_STATES.map((s) => (
                <option key={s} value={s}>
                  {friendlyLabel(s)} ({s})
                </option>
              ))}
            </select>
          </label>
          {isSupport ? (
            <label>
              Customer
              <EntityPicker
                value={filterCustomerId}
                onChange={setFilterCustomerId}
                options={customerOptions}
                onSearch={searchCustomers}
                placeholder="Search name or phone, or paste a UUID"
              />
            </label>
          ) : null}
          <label>
            Biller
            <EntityPicker
              value={filterBillerId}
              onChange={setFilterBillerId}
              options={billerOptions}
              placeholder={isSupport ? 'Biller UUID' : 'Pick a biller or paste a UUID'}
            />
          </label>
          <label>
            Limit
            <input
              type="number"
              min={1}
              max={100}
              value={filterLimit}
              onChange={(e) => setFilterLimit(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary" disabled={loading}>
            Search
          </button>
        </form>

        {items.length === 0 ? (
          <p className="hint">No payments found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Payment Ref</th>
                  <th>State</th>
                  <th>Amount</th>
                  <th>Fee</th>
                  <th>Total</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr
                    key={p.paymentRef}
                    className={p.paymentRef === selectedRef ? 'row-selected' : undefined}
                  >
                    <td>
                      <CopyValue value={p.paymentRef} />
                    </td>
                    <td>
                      <Badge value={p.state} />
                    </td>
                    <td className="mono">{p.amountEgp}</td>
                    <td className="mono">{p.feeEgp}</td>
                    <td className="mono">{p.totalEgp}</td>
                    <td>{formatTime(p.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={loading}
                        onClick={() => void run(() => inspectPayment(p.paymentRef))}
                      >
                        Inspect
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
            Load more payments
          </button>
        ) : null}
      </section>

      {detail ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Payment Detail: {detail.paymentRef}</h2>
              <p className="hint">
                Closed: {detail.closed ? 'Yes' : 'No'} · Version: {detail.stateVersion ?? '—'}
              </p>
            </div>
            <div className="row-wrap">
              <Badge value={detail.state} />
              <button
                type="button"
                className="btn-secondary"
                disabled={loading}
                onClick={() =>
                  void run(() => inspectPayment(detail.paymentRef), 'Payment detail refreshed')
                }
              >
                Reload Detail &amp; History
              </button>
            </div>
          </div>

          <div className="kv-grid">
            <div>
              <span className="kv-label">Customer ID</span>
              {detail.customerId ? <CopyValue value={detail.customerId} /> : '—'}
            </div>
            <div>
              <span className="kv-label">Wallet ID</span>
              {detail.walletId ? <CopyValue value={detail.walletId} /> : '—'}
            </div>
            <div>
              <span className="kv-label">Agent ID</span>
              {detail.agentId ? <CopyValue value={detail.agentId} /> : '—'}
            </div>
            <div>
              <span className="kv-label">Refund Deadline</span>
              <span>{formatTime(detail.refundDeadline)}</span>
            </div>
            <div>
              <span className="kv-label">Amounts (EGP)</span>
              <span className="mono">
                {detail.amountEgp} + {detail.feeEgp} fee = {detail.totalEgp}
              </span>
            </div>
            <div>
              <span className="kv-label">Rejection Reason</span>
              <span>{detail.rejectionReason ?? '—'}</span>
            </div>
          </div>

          {detail.refundRequest ? (
            <div className="sub-card">
              <h3>Refund Request</h3>
              <div className="kv-grid">
                <div>
                  <span className="kv-label">Refund Request ID</span>
                  <code className="mono">{detail.refundRequest.refundRequestId}</code>
                </div>
                <div>
                  <span className="kv-label">Status</span>
                  <Badge value={detail.refundRequest.status} />
                </div>
                <div>
                  <span className="kv-label">Reason</span>
                  <span>{detail.refundRequest.reason ?? detail.refundRequest.decisionReason ?? '—'}</span>
                </div>
              </div>
            </div>
          ) : null}

          {canRefund ? (
            <form
              className="form-row"
              style={{ marginTop: '1rem' }}
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  const res = await api<RefundRequestView>(
                    `/payments/${encodeURIComponent(detail.paymentRef)}/refunds`,
                    {
                      method: 'POST',
                      headers: { 'idempotency-key': idempotencyKey() },
                      body: JSON.stringify({ reason: refundReason }),
                    },
                  );
                  await inspectPayment(detail.paymentRef);
                  await search();
                  return res;
                }, 'Refund request submitted');
              }}
            >
              <label className="grow">
                Refund Reason
                <input
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  minLength={3}
                  maxLength={500}
                  required
                />
              </label>
              <button type="submit" className="btn-primary" disabled={loading}>
                Request Refund
              </button>
            </form>
          ) : null}

          <h3 style={{ marginTop: '1rem' }}>State Transition History</h3>
          {history.length === 0 ? (
            <p className="hint">No history entries.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>From</th>
                    <th>To</th>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item, idx) => (
                    <tr key={item.historyId ?? idx}>
                      <td>{formatTime(item.occurredAt)}</td>
                      <td>{item.fromState ?? '—'}</td>
                      <td>
                        <Badge value={item.toState} />
                      </td>
                      <td className="mono">{item.transitionEvent}</td>
                      <td>{item.actorType ?? '—'}</td>
                      <td>{item.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <JsonDetails data={data} />
    </div>
  );
}
