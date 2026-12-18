import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery, idempotencyKey } from '../api';
import {
  LEDGER_TRANSACTION_TYPES,
  type CustomerSummary,
  type LedgerTransactionType,
  type PageResponse,
  type Principal,
  type TopUpView,
  type WalletBalance,
  type WalletSummary,
  type WalletTransaction,
} from '../types';
import {
  Badge,
  CopyValue,
  EntityPicker,
  FieldHint,
  JsonDetails,
  MoneyInput,
  StatusAlert,
  formatTime,
  useApiAction,
  type PickerOption,
} from './Ui';

export function WalletSection({ principal }: { principal: Principal }) {
  const isAgent = principal.actorType === 'AGENT';
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [walletId, setWalletId] = useState('');
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  // Filters
  const [txType, setTxType] = useState<LedgerTransactionType | ''>('');
  const [txFrom, setTxFrom] = useState('');
  const [txTo, setTxTo] = useState('');
  const [txLimit, setTxLimit] = useState('25');

  // Card top-up (Customer)
  const [cardAmount, setCardAmount] = useState('500.00');
  const [cardToken, setCardToken] = useState('tok_ok');
  const [cardLast4, setCardLast4] = useState('4242');

  // Agent cash top-up (Agent -> Customer wallet)
  const [targetWalletId, setTargetWalletId] = useState('');
  const [targetCustomerId, setTargetCustomerId] = useState('');
  const [customerOptions, setCustomerOptions] = useState<PickerOption[]>([]);
  const [walletOptions, setWalletOptions] = useState<PickerOption[]>([]);
  const [cashAmount, setCashAmount] = useState('250.00');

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

  const searchWallets = useCallback(
    async () => {
      if (!targetCustomerId) {
        setWalletOptions([]);
        return;
      }
      const page = await api<PageResponse<WalletSummary>>(
        `/wallets${buildQuery({ customerId: targetCustomerId, limit: 50 })}`,
      );
      setWalletOptions(
        page.items.map((wallet) => ({
          value: wallet.walletId,
          label: `${wallet.ownerLabel} - ${wallet.walletType} (${wallet.status})`,
        })),
      );
    },
    [targetCustomerId],
  );

  const loadWalletAndHistory = useCallback(
    async (targetId: string, cursor?: string | null) => {
      const bal = await api<WalletBalance>(`/wallets/${encodeURIComponent(targetId)}`);
      setBalance(bal);
      setWalletId(bal.walletId);

      const qs = buildQuery({
        type: txType,
        from: txFrom ? new Date(txFrom).toISOString() : undefined,
        to: txTo ? new Date(txTo).toISOString() : undefined,
        limit: txLimit,
        cursor,
      });
      const page = await api<PageResponse<WalletTransaction>>(
        `/wallets/${encodeURIComponent(bal.walletId)}/transactions${qs}`,
      );
      setTransactions((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      return { balance: bal, transactions: page };
    },
    [txType, txFrom, txTo, txLimit],
  );

  useEffect(() => {
    void run(() => loadWalletAndHistory(principal.actorId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [principal.actorId]);

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{isAgent ? 'Agent Float Wallet' : 'My Wallet'}</h2>
            <p className="hint">
              {isAgent
                ? 'Your agent float balance used for cash top-ups.'
                : 'Your EGP wallet balance and shareable IDs for agent-assisted operations.'}
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() =>
              void run(
                () => loadWalletAndHistory(walletId || principal.actorId),
                'Balance and history refreshed',
              )
            }
          >
            Refresh Wallet
          </button>
        </div>

        {balance ? (
          <>
            <div className="stats-grid">
              <div className="stat-box">
                <span className="stat-label">Available Balance</span>
                <strong className="stat-value">{balance.availableEgp} EGP</strong>
              </div>
              <div className="stat-box">
                <span className="stat-label">Held Funds</span>
                <strong className="stat-value">{balance.heldEgp} EGP</strong>
              </div>
              <div className="stat-box">
                <span className="stat-label">Wallet Type</span>
                <strong>{balance.walletType}</strong>
              </div>
              <div className="stat-box">
                <span className="stat-label">Status</span>
                <Badge value={balance.status} />
              </div>
            </div>
            <div className="kv-grid" style={{ marginTop: '0.75rem' }}>
              <div>
                <span className="kv-label">{isAgent ? 'Agent ID' : 'Customer ID'}</span>
                <CopyValue value={principal.actorId} />
              </div>
              <div>
                <span className="kv-label">Wallet ID</span>
                <CopyValue value={balance.walletId} />
              </div>
            </div>
          </>
        ) : (
          <p className="hint">Loading wallet details…</p>
        )}
      </section>

      {!isAgent ? (
        <section className="card">
          <h2>Top Up Wallet (Card)</h2>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              if (!walletId) return;
              void run(async () => {
                const topUp = await api<TopUpView>(`/wallets/${encodeURIComponent(walletId)}/top-ups`, {
                  method: 'POST',
                  headers: { 'idempotency-key': idempotencyKey() },
                  body: JSON.stringify({
                    source: 'CARD',
                    amountEgp: cardAmount,
                    card: { token: cardToken, last4: cardLast4 },
                  }),
                });
                await loadWalletAndHistory(walletId);
                return topUp;
              }, 'Wallet credited via card top-up');
            }}
          >
            <label>
              Amount (EGP)
              <MoneyInput value={cardAmount} onChange={setCardAmount} required />
            </label>
            <label>
              Card token
              <select value={cardToken} onChange={(e) => setCardToken(e.target.value)}>
                <option value="tok_ok">tok_ok (Authorized)</option>
                <option value="tok_decline">tok_decline (Declined 422)</option>
                <option value="tok_unknown">tok_unknown (Gateway 502)</option>
              </select>
            </label>
            <label>
              Last 4 digits
              <input
                value={cardLast4}
                onChange={(e) => setCardLast4(e.target.value)}
                pattern="\d{4}"
                maxLength={4}
                required
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading || !walletId}>
              Top Up with Card
            </button>
          </form>
        </section>
      ) : (
        <section className="card">
          <h2>Customer Cash Top-Up (Agent Float)</h2>
          <p className="hint">
            Credits the customer&apos;s wallet and debits your agent float in one atomic ledger transaction.
          </p>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const topUp = await api<TopUpView>(
                  `/wallets/${encodeURIComponent(targetWalletId)}/top-ups`,
                  {
                    method: 'POST',
                    headers: { 'idempotency-key': idempotencyKey() },
                    body: JSON.stringify({
                      source: 'AGENT_CASH',
                      amountEgp: cashAmount,
                      customerId: targetCustomerId,
                    }),
                  },
                );
                await loadWalletAndHistory(walletId || principal.actorId);
                return topUp;
              }, `Credited ${cashAmount} EGP to customer wallet`);
            }}
          >
            <label>
              Customer
              <EntityPicker
                value={targetCustomerId}
                onChange={(next) => {
                  setTargetCustomerId(next);
                  setTargetWalletId('');
                }}
                options={customerOptions}
                onSearch={searchCustomers}
                placeholder="Search name or phone, or paste a UUID"
                required
              />
              <FieldHint>Search needs 3+ characters.</FieldHint>
            </label>
            <label>
              Customer Wallet
              <EntityPicker
                value={targetWalletId}
                onChange={setTargetWalletId}
                options={walletOptions}
                onSearch={searchWallets}
                placeholder={targetCustomerId ? 'Pick a wallet' : 'Pick a customer first'}
                required
                disabled={!targetCustomerId}
              />
              <FieldHint>Only this customer&apos;s wallets are listed.</FieldHint>
            </label>
            <label>
              Amount (EGP)
              <MoneyInput value={cashAmount} onChange={setCashAmount} required />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Submit Cash Top-Up
            </button>
          </form>
        </section>
      )}

      <section className="card">
        <h2>Ledger Transaction History</h2>
        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => loadWalletAndHistory(walletId || principal.actorId));
          }}
        >
          <label>
            Type
            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value as LedgerTransactionType | '')}
            >
              <option value="">All types</option>
              {LEDGER_TRANSACTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="datetime-local" value={txFrom} onChange={(e) => setTxFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="datetime-local" value={txTo} onChange={(e) => setTxTo(e.target.value)} />
          </label>
          <label>
            Limit
            <input
              type="number"
              min={1}
              max={100}
              value={txLimit}
              onChange={(e) => setTxLimit(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-secondary" disabled={loading || !walletId}>
            Filter History
          </button>
        </form>

        {transactions.length === 0 ? (
          <p className="hint">No ledger transactions found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Type</th>
                  <th>Direction</th>
                  <th>Effect</th>
                  <th>Amount (EGP)</th>
                  <th>Payment Ref</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.ledgerLineId}>
                    <td>{formatTime(tx.occurredAt)}</td>
                    <td>
                      <Badge value={tx.transactionType} />
                    </td>
                    <td>{tx.direction}</td>
                    <td>{tx.effect}</td>
                    <td className="mono">{tx.amountEgp}</td>
                    <td className="mono">{tx.paymentRef ?? '—'}</td>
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
            onClick={() => void run(() => loadWalletAndHistory(walletId, nextCursor))}
          >
            Load more transactions
          </button>
        ) : null}

        <JsonDetails data={data} />
      </section>
    </div>
  );
}
