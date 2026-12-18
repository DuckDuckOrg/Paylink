import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery } from '../api';
import type {
  AccountBlockView,
  CustomerSummary,
  CustomerView,
  PageResponse,
  PaymentDetail,
  PaymentView,
  RefundRequestView,
  StepUpAction,
  StepUpToken,
  WalletBalance,
  WalletSummary,
  WalletTransaction,
} from '../types';
import {
  Badge,
  CopyValue,
  EntityPicker,
  JsonDetails,
  StatusAlert,
  StepUpWidget,
  formatTime,
  stepUpHeaders,
  useApiAction,
  type PickerOption,
} from './Ui';

const SUPPORT_STEP_UP_ACTIONS: readonly StepUpAction[] = [
  'REFUND_APPROVE',
  'REFUND_REJECT',
  'PAYMENT_RESOLVE',
  'CUSTOMER_VERIFY',
  'ACCOUNT_BLOCK',
  'ACCOUNT_UNBLOCK',
];

export function SupportSection() {
  const [stepUp, setStepUp] = useState<StepUpToken | null>(null);
  const [payments, setPayments] = useState<PaymentView[]>([]);
  const [paymentRef, setPaymentRef] = useState('');
  const [refundRequestId, setRefundRequestId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [walletLookupId, setWalletLookupId] = useState('');
  const [walletBalance, setWalletBalance] = useState<WalletBalance | null>(null);
  const [walletTx, setWalletTx] = useState<WalletTransaction[]>([]);
  const [customerOptions, setCustomerOptions] = useState<PickerOption[]>([]);
  const [walletOptions, setWalletOptions] = useState<PickerOption[]>([]);

  // Resolution
  const [resolutionOutcome, setResolutionOutcome] = useState<'COMPLETED' | 'FAILED'>('COMPLETED');
  const [resolutionEvidence, setResolutionEvidence] = useState('Biller portal confirmed status.');

  // Refund decision
  const [refundReason, setRefundReason] = useState('Verified against biller statement.');

  // KYC upgrade
  const [nationalId, setNationalId] = useState('');
  const [kycEvidence, setKycEvidence] = useState('');

  // Block / Unblock
  const [accountId, setAccountId] = useState('');
  const [subjectType, setSubjectType] = useState<'CUSTOMER' | 'AGENT'>('CUSTOMER');
  const [reasonCode, setReasonCode] = useState('FRAUD_REVIEW');
  const [blockReasonText, setBlockReasonText] = useState('Suspicious activity under review.');
  const [blockedUntil, setBlockedUntil] = useState('');
  const [unblockReasonText, setUnblockReasonText] = useState('Review completed, cleared.');

  const { data, error, success, loading, run, setError } = useApiAction({
    onError: (caught) => {
      const status = (caught as { status?: number }).status;
      if (status === 401 || status === 403) setStepUp(null);
    },
  });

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

  const searchWallets = useCallback(async () => {
    const page = await api<PageResponse<WalletSummary>>('/wallets?limit=50');
    setWalletOptions(
      page.items.map((wallet) => ({
        value: wallet.walletId,
        label: `${wallet.ownerLabel} - ${wallet.walletType} (${wallet.status})`,
      })),
    );
  }, []);

  const loadQueue = useCallback(async () => {
    const page = await api<PageResponse<PaymentView>>('/payments?limit=25');
    setPayments(page.items);
    return page;
  }, []);

  useEffect(() => {
    void run(loadQueue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectPayment = async (ref: string) => {
    const detail = await api<PaymentDetail>(`/payments/${encodeURIComponent(ref)}`);
    setPaymentRef(detail.paymentRef);
    if (detail.customerId) {
      setCustomerId(detail.customerId);
      setAccountId(detail.customerId);
    }
    if (detail.walletId) {
      setWalletLookupId(detail.walletId);
    }
    setRefundRequestId(detail.refundRequest?.refundRequestId ?? '');
    return detail;
  };

  const requireStepUpHeader = (action: StepUpAction): Record<string, string> | null => {
    const result = stepUpHeaders(stepUp, action);
    if ('error' in result) {
      setError(result.error);
      if (stepUp && new Date(stepUp.expiresAt).getTime() <= Date.now()) {
        setStepUp(null);
      }
      return null;
    }
    return result.headers;
  };

  return (
    <div className="stack">
      <StepUpWidget actions={SUPPORT_STEP_UP_ACTIONS} activeToken={stepUp} onToken={setStepUp} />
      <StatusAlert error={error} success={success} />

      <section className="card">
        <div className="card-header">
          <div>
            <h2>Support Payment Queue</h2>
            <p className="hint">
              Click any payment to auto-fill Payment Ref, Customer ID, Wallet ID, and Refund Request ID below.
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(loadQueue, 'Queue refreshed')}
          >
            Refresh Queue
          </button>
        </div>

        {payments.length === 0 ? (
          <p className="hint">No payments found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Payment Ref</th>
                  <th>State</th>
                  <th>Total EGP</th>
                  <th>Customer ID</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr
                    key={p.paymentRef}
                    className={p.paymentRef === paymentRef ? 'row-selected' : undefined}
                  >
                    <td>
                      <CopyValue value={p.paymentRef} />
                    </td>
                    <td>
                      <Badge value={p.state} />
                    </td>
                    <td className="mono">{p.totalEgp}</td>
                    <td>{p.customerId ? <CopyValue value={p.customerId} /> : '—'}</td>
                    <td>{formatTime(p.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={loading}
                        onClick={() =>
                          void run(() => selectPayment(p.paymentRef), `Loaded ${p.paymentRef}`)
                        }
                      >
                        Select
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Wallet Inspector (Support Read)</h2>
        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const bal = await api<WalletBalance>(`/wallets/${encodeURIComponent(walletLookupId)}`);
              const tx = await api<PageResponse<WalletTransaction>>(
                `/wallets/${encodeURIComponent(bal.walletId)}/transactions?limit=15`,
              );
              setWalletBalance(bal);
              setWalletTx(tx.items);
              return { balance: bal, transactions: tx };
            }, 'Wallet loaded');
          }}
        >
          <label className="grow">
            Wallet
            <EntityPicker
              value={walletLookupId}
              onChange={setWalletLookupId}
              options={walletOptions}
              onSearch={searchWallets}
              placeholder="Search a wallet or paste a UUID"
              required
            />
          </label>
          <button type="submit" className="btn-secondary" disabled={loading}>
            Inspect Wallet
          </button>
        </form>

        {walletBalance ? (
          <div className="sub-card">
            <div className="stats-grid">
              <div className="stat-box">
                <span className="stat-label">Available</span>
                <strong className="stat-value">{walletBalance.availableEgp} EGP</strong>
              </div>
              <div className="stat-box">
                <span className="stat-label">Held</span>
                <strong className="stat-value">{walletBalance.heldEgp} EGP</strong>
              </div>
              <div className="stat-box">
                <span className="stat-label">Type</span>
                <strong>{walletBalance.walletType}</strong>
              </div>
              <div className="stat-box">
                <span className="stat-label">Status</span>
                <Badge value={walletBalance.status} />
              </div>
            </div>
            {walletTx.length > 0 ? (
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Type</th>
                      <th>Direction</th>
                      <th>Amount</th>
                      <th>Payment Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {walletTx.map((t) => (
                      <tr key={t.ledgerLineId}>
                        <td>{formatTime(t.occurredAt)}</td>
                        <td>{t.transactionType}</td>
                        <td>{t.direction}</td>
                        <td className="mono">{t.amountEgp}</td>
                        <td className="mono">{t.paymentRef ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="two-col">
        <section className="card">
          <h2>Resolve UNKNOWN Payment</h2>
          <p className="hint">Requires Step-Up action: <code>PAYMENT_RESOLVE</code>.</p>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const headers = requireStepUpHeader('PAYMENT_RESOLVE');
              if (!headers) return;
              void run(async () => {
                const res = await api<PaymentView>(
                  `/support/payments/${encodeURIComponent(paymentRef)}/resolution`,
                  {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      outcome: resolutionOutcome,
                      evidence: resolutionEvidence,
                    }),
                  },
                );
                setStepUp(null);
                await loadQueue();
                return res;
              }, `Payment resolved as ${resolutionOutcome}`);
            }}
          >
            <label>
              Payment Ref
              <input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} required />
            </label>
            <label>
              Outcome
              <select
                value={resolutionOutcome}
                onChange={(e) => setResolutionOutcome(e.target.value as 'COMPLETED' | 'FAILED')}
              >
                <option value="COMPLETED">COMPLETED</option>
                <option value="FAILED">FAILED</option>
              </select>
            </label>
            <label>
              Evidence
              <input
                value={resolutionEvidence}
                onChange={(e) => setResolutionEvidence(e.target.value)}
                minLength={3}
                maxLength={500}
                required
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Resolve Payment
            </button>
          </form>
        </section>

        <section className="card">
          <h2>Refund Decision</h2>
          <p className="hint">
            Requires <code>REFUND_APPROVE</code> or <code>REFUND_REJECT</code>.
          </p>
          <div className="form-grid">
            <label>
              Refund Request ID (UUID)
              <input
                value={refundRequestId}
                onChange={(e) => setRefundRequestId(e.target.value)}
                placeholder="Refund Request UUID"
                required
              />
            </label>
            <label>
              Decision Reason
              <input
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                minLength={3}
                maxLength={500}
                required
              />
            </label>
            <div className="row-wrap">
              <button
                type="button"
                className="btn-primary"
                disabled={loading || !refundRequestId}
                onClick={() => {
                  const headers = requireStepUpHeader('REFUND_APPROVE');
                  if (!headers) return;
                  void run(async () => {
                    const res = await api<RefundRequestView>(
                      `/refunds/${encodeURIComponent(refundRequestId)}/approve`,
                      {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ reason: refundReason }),
                      },
                    );
                    setStepUp(null);
                    await loadQueue();
                    return res;
                  }, 'Refund approved');
                }}
              >
                Approve Refund
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={loading || !refundRequestId}
                onClick={() => {
                  const headers = requireStepUpHeader('REFUND_REJECT');
                  if (!headers) return;
                  void run(async () => {
                    const res = await api<RefundRequestView>(
                      `/refunds/${encodeURIComponent(refundRequestId)}/reject`,
                      {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ reason: refundReason }),
                      },
                    );
                    setStepUp(null);
                    await loadQueue();
                    return res;
                  }, 'Refund rejected');
                }}
              >
                Reject Refund
              </button>
            </div>
          </div>
        </section>

        <section className="card">
          <h2>Upgrade Customer KYC Tier</h2>
          <p className="hint">Requires Step-Up action: <code>CUSTOMER_VERIFY</code>.</p>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const headers = requireStepUpHeader('CUSTOMER_VERIFY');
              if (!headers) return;
              void run(async () => {
                const res = await api<CustomerView>(
                  `/customers/${encodeURIComponent(customerId)}/verification`,
                  {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ nationalId, evidence: kycEvidence }),
                  },
                );
                setStepUp(null);
                return res;
              }, 'Customer upgraded to VERIFIED');
            }}
          >
            <label>
              Customer
              <EntityPicker
                value={customerId}
                onChange={setCustomerId}
                options={customerOptions}
                onSearch={searchCustomers}
                placeholder="Search name or phone, or paste a UUID"
                required
              />
            </label>
            <label>
              National ID (14 digits)
              <input
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
                pattern="[0-9]{14}"
                placeholder="29001011234567"
                required
              />
            </label>
            <label>
              Unique Evidence Reference
              <input
                value={kycEvidence}
                onChange={(e) => setKycEvidence(e.target.value)}
                placeholder="kyc-case-2026-0001"
                minLength={3}
                maxLength={128}
                required
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Approve KYC Upgrade
            </button>
          </form>
        </section>

        <section className="card">
          <h2>Block / Unblock Account</h2>
          <p className="hint">
            Requires <code>ACCOUNT_BLOCK</code> or <code>ACCOUNT_UNBLOCK</code>.
          </p>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const headers = requireStepUpHeader('ACCOUNT_BLOCK');
              if (!headers) return;
              void run(async () => {
                const body = {
                  subjectType,
                  reasonCode,
                  reasonText: blockReasonText,
                  ...(blockedUntil ? { blockedUntil: new Date(blockedUntil).toISOString() } : {}),
                };
                const res = await api<AccountBlockView>(
                  `/accounts/${encodeURIComponent(accountId)}/block`,
                  {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body),
                  },
                );
                setStepUp(null);
                return res;
              }, `Account ${accountId} blocked`);
            }}
          >
            <label>
              Account
              <EntityPicker
                value={accountId}
                onChange={setAccountId}
                options={customerOptions}
                onSearch={searchCustomers}
                placeholder="Customer/Agent UUID, or search a customer"
                required
              />
            </label>
            <label>
              Subject Type
              <select
                value={subjectType}
                onChange={(e) => setSubjectType(e.target.value as 'CUSTOMER' | 'AGENT')}
              >
                <option value="CUSTOMER">CUSTOMER</option>
                <option value="AGENT">AGENT</option>
              </select>
            </label>
            <label>
              Reason Code
              <input
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                minLength={2}
                maxLength={40}
                required
              />
            </label>
            <label>
              Block Reason Text
              <input
                value={blockReasonText}
                onChange={(e) => setBlockReasonText(e.target.value)}
                minLength={3}
                maxLength={255}
                required
              />
            </label>
            <label>
              Blocked Until (optional)
              <input
                type="datetime-local"
                value={blockedUntil}
                onChange={(e) => setBlockedUntil(e.target.value)}
              />
            </label>
            <button type="submit" className="btn-danger" disabled={loading}>
              Block Account
            </button>
          </form>

          <form
            className="form-row"
            style={{ marginTop: '0.75rem' }}
            onSubmit={(event) => {
              event.preventDefault();
              const headers = requireStepUpHeader('ACCOUNT_UNBLOCK');
              if (!headers) return;
              void run(async () => {
                const res = await api<AccountBlockView>(
                  `/accounts/${encodeURIComponent(accountId)}/unblock`,
                  {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ reasonText: unblockReasonText }),
                  },
                );
                setStepUp(null);
                return res;
              }, `Account ${accountId} unblocked`);
            }}
          >
            <label className="grow">
              Unblock Reason Text
              <input
                value={unblockReasonText}
                onChange={(e) => setUnblockReasonText(e.target.value)}
                minLength={3}
                maxLength={255}
                required
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading || !accountId}>
              Unblock Account
            </button>
          </form>
        </section>
      </div>

      <JsonDetails data={data} />
    </div>
  );
}
