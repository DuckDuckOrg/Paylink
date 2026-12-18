import { useState } from 'react';
import {
  ApiError,
  api,
  clearAuth,
  getPrincipal,
  idempotencyKey,
  setPrincipal,
  setToken,
  type Principal,
} from './api';

type Tab = 'auth' | 'wallet' | 'billers' | 'pay' | 'payments' | 'admin' | 'notifications';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'auth', label: 'Login / OTP' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'billers', label: 'Billers' },
  { id: 'pay', label: 'Inquire / Pay' },
  { id: 'payments', label: 'Payments' },
  { id: 'admin', label: 'Admin' },
  { id: 'notifications', label: 'Notifications' },
];

function useCall() {
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const call = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null);
    try {
      setResult(await fn());
    } catch (caught) {
      setResult(null);
      setError(
        caught instanceof ApiError
          ? `${caught.status}: ${JSON.stringify(caught.body)}`
          : caught instanceof Error
            ? caught.message
            : String(caught),
      );
    }
  };
  return { result, error, call };
}

function Output({ result, error }: { result: unknown; error: string | null }) {
  if (error) {
    return <p className="error">{error}</p>;
  }
  return result === null ? null : <pre>{JSON.stringify(result, null, 2)}</pre>;
}

function AuthPanel({ onAuthenticated }: { onAuthenticated: (principal: Principal) => void }) {
  const { result, error, call } = useCall();
  const [username, setUsername] = useState('customer1');
  const [password, setPassword] = useState('password123');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');

  return (
    <section>
      <h2>Login / OTP</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const challenge = await api<{ challengeId: string; devOtp?: string }>('/auth/login', {
              method: 'POST',
              body: JSON.stringify({ username, password }),
            });
            setChallengeId(challenge.challengeId);
            if (challenge.devOtp) {
              setOtp(challenge.devOtp);
            }
            return challenge;
          });
        }}
      >
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit">Start login</button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const pair = await api<{ accessToken: string; principal: Principal }>(
              '/auth/otp/verify',
              {
                method: 'POST',
                body: JSON.stringify({ challengeId, otp }),
              },
            );
            setToken(pair.accessToken);
            onAuthenticated(pair.principal);
            return pair;
          });
        }}
      >
        <label>
          Challenge id
          <input value={challengeId} onChange={(e) => setChallengeId(e.target.value)} />
        </label>
        <label>
          OTP
          <input value={otp} onChange={(e) => setOtp(e.target.value)} />
        </label>
        <button type="submit">Verify OTP</button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/auth/me'));
        }}
      >
        <button type="submit">Read /auth/me</button>
      </form>

      <Output result={result} error={error} />
    </section>
  );
}

function WalletPanel() {
  const { result, error, call } = useCall();
  const [walletId, setWalletId] = useState('');
  const [amount, setAmount] = useState('50.00');
  const [source, setSource] = useState<'CARD' | 'AGENT_CASH'>('CARD');

  return (
    <section>
      <h2>Wallet</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/wallets/${walletId}`));
        }}
      >
        <label>
          Wallet id
          <input value={walletId} onChange={(e) => setWalletId(e.target.value)} />
        </label>
        <button type="submit">Balance</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/wallets/${walletId}/transactions`));
        }}
      >
        <button type="submit">History</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/wallets/${walletId}/top-ups`, {
              method: 'POST',
              headers: { 'idempotency-key': idempotencyKey() },
              body: JSON.stringify({
                source,
                amountEgp: amount,
                ...(source === 'CARD' ? { card: { token: 'tok_ok', last4: '4242' } } : {}),
              }),
            }),
          );
        }}
      >
        <label>
          Source
          <select value={source} onChange={(e) => setSource(e.target.value as 'CARD' | 'AGENT_CASH')}>
            <option value="CARD">CARD</option>
            <option value="AGENT_CASH">AGENT_CASH</option>
          </select>
        </label>
        <label>
          Amount EGP
          <input value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <button type="submit">Top up</button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function BillersPanel() {
  const { result, error, call } = useCall();
  const [billerId, setBillerId] = useState('');
  const [serviceId, setServiceId] = useState('');

  return (
    <section>
      <h2>Billers</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/billers'));
        }}
      >
        <button type="submit">List billers</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/billers/${billerId}/services/${serviceId}/fields`));
        }}
      >
        <label>
          Biller id
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} />
        </label>
        <label>
          Service id
          <input value={serviceId} onChange={(e) => setServiceId(e.target.value)} />
        </label>
        <button type="submit">Required fields</button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function PayPanel() {
  const { result, error, call } = useCall();
  const [billerId, setBillerId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [fieldName, setFieldName] = useState('meter');
  const [fieldValue, setFieldValue] = useState('M-OK-350');
  const [quoteId, setQuoteId] = useState('');

  const fields = [{ fieldName, value: fieldValue }];

  return (
    <section>
      <h2>Inquire / Pay</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const quote = await api<{ quoteId: string }>(
              `/billers/${billerId}/services/${serviceId}/inquiries`,
              { method: 'POST', body: JSON.stringify({ fields }) },
            );
            setQuoteId(quote.quoteId);
            return quote;
          });
        }}
      >
        <label>
          Biller id
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} />
        </label>
        <label>
          Service id
          <input value={serviceId} onChange={(e) => setServiceId(e.target.value)} />
        </label>
        <label>
          Field
          <input value={fieldName} onChange={(e) => setFieldName(e.target.value)} />
        </label>
        <label>
          Value
          <input value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />
        </label>
        <button type="submit">Inquire</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api('/payments', {
              method: 'POST',
              headers: { 'idempotency-key': idempotencyKey() },
              body: JSON.stringify({ quoteId, billerFields: fields }),
            }),
          );
        }}
      >
        <label>
          Quote id
          <input value={quoteId} onChange={(e) => setQuoteId(e.target.value)} />
        </label>
        <button type="submit">Pay</button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function PaymentsPanel() {
  const { result, error, call } = useCall();
  const [paymentRef, setPaymentRef] = useState('');
  const [state, setState] = useState('');

  return (
    <section>
      <h2>Payments</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/payments${state ? `?state=${state}` : ''}`));
        }}
      >
        <label>
          State filter
          <input value={state} onChange={(e) => setState(e.target.value)} />
        </label>
        <button type="submit">Search</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/payments/${paymentRef}`));
        }}
      >
        <label>
          Payment ref
          <input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
        </label>
        <button type="submit">Detail</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/payments/${paymentRef}/history`));
        }}
      >
        <button type="submit">History</button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function AdminPanel() {
  const { result, error, call } = useCall();
  const [billerId, setBillerId] = useState('');
  const [feeAmount, setFeeAmount] = useState('2.50');
  const [tier, setTier] = useState('BASIC');

  return (
    <section>
      <h2>Admin</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/fee-rules'));
        }}
      >
        <button type="submit">List fee rules</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api('/admin/fee-rules', {
              method: 'POST',
              body: JSON.stringify({
                billerId,
                formulaType: 'FLAT',
                flatAmountEgp: feeAmount,
                effectiveFrom: new Date().toISOString(),
              }),
            }),
          );
        }}
      >
        <label>
          Biller id
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} />
        </label>
        <label>
          Flat fee EGP
          <input value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
        </label>
        <button type="submit">Create fee rule</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api('/admin/limit-rules', {
              method: 'POST',
              body: JSON.stringify({
                verificationTier: tier,
                minPaymentEgp: '5.00',
                maxPaymentEgp: '10000.00',
                singlePaymentCapEgp: tier === 'BASIC' ? '5000.00' : '10000.00',
                dailyAllowanceEgp: tier === 'BASIC' ? '5000.00' : '30000.00',
                effectiveFrom: new Date().toISOString(),
              }),
            }),
          );
        }}
      >
        <label>
          Tier
          <select value={tier} onChange={(e) => setTier(e.target.value)}>
            <option value="BASIC">BASIC</option>
            <option value="VERIFIED">VERIFIED</option>
          </select>
        </label>
        <button type="submit">Create limit rule</button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/billers'));
        }}
      >
        <button type="submit">List admin billers</button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function NotificationsPanel() {
  const { result, error, call } = useCall();
  return (
    <section>
      <h2>Notifications</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/notifications'));
        }}
      >
        <button type="submit">List notifications</button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

const visibleTabs = (principal: Principal): Tab[] => {
  if (principal.actorType === 'CUSTOMER' || principal.actorType === 'AGENT') {
    return ['wallet', 'billers', 'pay', 'payments', 'notifications'];
  }
  if (principal.actorType === 'STAFF') {
    if (principal.role === 'ADMIN') {
      return ['admin', 'payments', 'notifications'];
    }
    return ['payments', 'notifications'];
  }
  return [];
};

export function App() {
  const [principal, setPrincipalState] = useState<Principal | null>(getPrincipal());
  const [tab, setTab] = useState<Tab>('auth');

  if (!principal) {
    return (
      <>
        <header>
          <h1>PayLink</h1>
        </header>
        <main>
          <AuthPanel
            onAuthenticated={(next) => {
              setPrincipal(next);
              setPrincipalState(next);
              setTab(visibleTabs(next)[0] ?? 'payments');
            }}
          />
        </main>
      </>
    );
  }

  const tabs = visibleTabs(principal);
  const active = tabs.includes(tab) ? tab : (tabs[0] ?? 'payments');

  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Expired token: clear the local state anyway.
    }
    clearAuth();
    setPrincipalState(null);
  };

  return (
    <>
      <header className="bar">
        <h1>PayLink</h1>
        <span className="who">
          {principal.actorType}
          {principal.role ? ` / ${principal.role}` : ''}
        </span>
        <button onClick={() => void logout()}>Log out</button>
      </header>
      <nav>
        {tabs.map((id) => (
          <button key={id} aria-pressed={active === id} onClick={() => setTab(id)}>
            {TABS.find((entry) => entry.id === id)?.label ?? id}
          </button>
        ))}
      </nav>
      <main>
        {active === 'wallet' ? <WalletPanel /> : null}
        {active === 'billers' ? <BillersPanel /> : null}
        {active === 'pay' ? <PayPanel /> : null}
        {active === 'payments' ? <PaymentsPanel /> : null}
        {active === 'admin' ? <AdminPanel /> : null}
        {active === 'notifications' ? <NotificationsPanel /> : null}
      </main>
    </>
  );
}
