import { useState, useCallback } from 'react';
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

type Tab =
  | 'auth'
  | 'signup'
  | 'wallet'
  | 'billers'
  | 'pay'
  | 'payments'
  | 'support'
  | 'admin'
  | 'notifications'
  | 'recon'
  | 'audit';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'auth', label: 'Login / OTP' },
  { id: 'signup', label: 'Sign up' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'billers', label: 'Billers' },
  { id: 'pay', label: 'Inquire / Pay' },
  { id: 'payments', label: 'Payments' },
  { id: 'support', label: 'Support' },
  { id: 'admin', label: 'Admin' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'recon', label: 'Reconciliation' },
  { id: 'audit', label: 'Audit' },
];

function useCall() {
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const call = useCallback(async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null);
    setLoading(true);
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
    } finally {
      setLoading(false);
    }
  }, []);

  return { result, error, loading, call };
}

function Output({ result, error }: { result: unknown; error: string | null }) {
  if (error) {
    return <p className="error">{error}</p>;
  }
  return result === null ? null : <pre>{JSON.stringify(result, null, 2)}</pre>;
}

function AuthPanel({ onAuthenticated }: { onAuthenticated: (principal: Principal) => void }) {
  const { result, error, loading, call } = useCall();
  const [username, setUsername] = useState('01412509748@paylink.local');
  const [password, setPassword] = useState('stringstring');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [stepUpAction, setStepUpAction] = useState('APPROVE_REFUND');
  const [stepUpChallengeId, setStepUpChallengeId] = useState('');
  const [stepUpOtp, setStepUpOtp] = useState('');
  const [stepUpDevOtp, setStepUpDevOtp] = useState('');
  const [stepUpToken, setStepUpToken] = useState('');

  return (
    <section>
      <h2>Login / OTP</h2>
      <p className="hint">
        Development returns <code>devOtp</code> when <code>AUTH_DEV_OTP_ECHO</code> is on. S6 also
        delivers the OTP asynchronously (<code>NOTIFICATION_DELIVERY=console|smtp</code>).
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const challenge = await api<{
              challengeId: string;
              devOtp?: string;
              expiresAt: string;
            }>('/auth/login', {
              method: 'POST',
              body: JSON.stringify({ username, password }),
            });
            setChallengeId(challenge.challengeId);
            if (challenge.devOtp) {
              setOtp(challenge.devOtp);
              setDevOtp(challenge.devOtp);
            }
            return challenge;
          });
        }}
      >
        <label>
          Username (email)
          <input value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit" disabled={loading}>
          Start login
        </button>
      </form>

      {devOtp ? (
        <div className="dev-otp-box">
          <strong>Dev OTP (auto-filled): </strong>
          <code>{devOtp}</code>
          <button type="button" onClick={() => setOtp(devOtp)}>
            Use this OTP
          </button>
        </div>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const pair = await api<{
              accessToken: string;
              refreshToken: string;
              principal: Principal;
            }>('/auth/otp/verify', {
              method: 'POST',
              body: JSON.stringify({ challengeId, otp }),
            });
            setToken(pair.accessToken);
            setRefreshToken(pair.refreshToken);
            onAuthenticated(pair.principal);
            return pair;
          });
        }}
      >
        <label>
          Challenge id
          <input value={challengeId} onChange={(e) => setChallengeId(e.target.value)} required />
        </label>
        <label>
          OTP
          <input value={otp} onChange={(e) => setOtp(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Verify OTP
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/auth/me'));
        }}
      >
        <button type="submit" disabled={loading}>
          Read /auth/me
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const pair = await api<{ accessToken: string; refreshToken: string; principal: Principal }>(
              '/auth/token/refresh',
              {
                method: 'POST',
                body: JSON.stringify({ refreshToken }),
              },
            );
            setToken(pair.accessToken);
            setRefreshToken(pair.refreshToken);
            onAuthenticated(pair.principal);
            return pair;
          });
        }}
      >
        <label>
          Refresh token
          <input value={refreshToken} onChange={(e) => setRefreshToken(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Refresh tokens
        </button>
      </form>

      <hr />
      <h3>Step-up OTP</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const challenge = await api<{ challengeId: string; devOtp?: string }>(
              '/auth/step-up/challenge',
              {
                method: 'POST',
                body: JSON.stringify({ action: stepUpAction }),
              },
            );
            setStepUpChallengeId(challenge.challengeId);
            if (challenge.devOtp) {
              setStepUpOtp(challenge.devOtp);
              setStepUpDevOtp(challenge.devOtp);
            }
            return challenge;
          });
        }}
      >
        <label>
          Action
          <input value={stepUpAction} onChange={(e) => setStepUpAction(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Challenge
        </button>
      </form>
      {stepUpDevOtp ? (
        <div className="dev-otp-box">
          <strong>Step-up Dev OTP: </strong>
          <code>{stepUpDevOtp}</code>
        </div>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const token = await api<{ stepUpToken: string }>('/auth/step-up', {
              method: 'POST',
              body: JSON.stringify({
                action: stepUpAction,
                otp: stepUpOtp,
                challengeId: stepUpChallengeId || undefined,
              }),
            });
            setStepUpToken(token.stepUpToken);
            return token;
          });
        }}
      >
        <label>
          Step-up OTP
          <input value={stepUpOtp} onChange={(e) => setStepUpOtp(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Verify step-up
        </button>
      </form>
      {stepUpToken ? (
        <p className="hint">
          Step-up token ready: <code>{stepUpToken.slice(0, 24)}…</code> (paste into Support forms)
        </p>
      ) : null}

      <Output result={result} error={error} />
    </section>
  );
}

function SignupPanel({ onRegistered }: { onRegistered: (email: string) => void }) {
  const { result, error, loading, call } = useCall();
  const [phone, setPhone] = useState('01500000001');
  const [password, setPassword] = useState('password123');
  const [fullName, setFullName] = useState('New Customer');
  const [nationalId, setNationalId] = useState('29001011234567');

  return (
    <section>
      <h2>Sign up</h2>
      <p className="hint">
        Public <code>POST /customers</code>. Login email becomes <code>{'{phone}'}@paylink.local</code>.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const customer = await api<{ customerId: string; phone: string }>('/customers', {
              method: 'POST',
              body: JSON.stringify({ phone, password, fullName, nationalId }),
            });
            onRegistered(`${customer.phone}@paylink.local`);
            return customer;
          });
        }}
      >
        <label>
          Phone
          <input value={phone} onChange={(e) => setPhone(e.target.value)} required pattern="01[0-9]{9}" />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
        </label>
        <label>
          Full name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={3} />
        </label>
        <label>
          National ID
          <input value={nationalId} onChange={(e) => setNationalId(e.target.value)} required pattern="[0-9]{14}" />
        </label>
        <button type="submit" disabled={loading}>
          Register
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function WalletPanel() {
  const { result, error, loading, call } = useCall();
  const [walletId, setWalletId] = useState('4abab057-653b-483a-8aff-fc117d28d1e4');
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
          <input value={walletId} onChange={(e) => setWalletId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Balance
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/wallets/${walletId}/transactions`));
        }}
      >
        <button type="submit" disabled={loading}>
          History
        </button>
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
          <input value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Top up
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function BillersPanel() {
  const { result, error, loading, call } = useCall();
  const [billerId, setBillerId] = useState('');
  const [serviceId, setServiceId] = useState('');

  return (
    <section>
      <h2>Billers</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const list = await api<Array<{ billerId: string; services?: Array<{ serviceId: string }> }>>(
              '/billers',
            );
            const first = list[0];
            if (first) {
              setBillerId(first.billerId);
              const svc = first.services?.[0]?.serviceId;
              if (svc) setServiceId(svc);
            }
            return list;
          });
        }}
      >
        <button type="submit" disabled={loading}>
          List billers
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/billers/${billerId}/services/${serviceId}/fields`));
        }}
      >
        <label>
          Biller id
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} required />
        </label>
        <label>
          Service id
          <input value={serviceId} onChange={(e) => setServiceId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Required fields
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function PayPanel() {
  const { result, error, loading, call } = useCall();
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
            const quote = await api<{ quoteId: string; totalEgp: string }>(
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
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} required />
        </label>
        <label>
          Service id
          <input value={serviceId} onChange={(e) => setServiceId(e.target.value)} required />
        </label>
        <label>
          Field
          <input value={fieldName} onChange={(e) => setFieldName(e.target.value)} required />
        </label>
        <label>
          Value
          <input value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Inquire
        </button>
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
          <input value={quoteId} onChange={(e) => setQuoteId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Pay
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function PaymentsPanel() {
  const { result, error, loading, call } = useCall();
  const [paymentRef, setPaymentRef] = useState('');
  const [state, setState] = useState('');
  const [refundReason, setRefundReason] = useState('Customer request');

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
        <button type="submit" disabled={loading}>
          Search
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/payments/${paymentRef}`));
        }}
      >
        <label>
          Payment ref
          <input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Detail
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/payments/${paymentRef}/history`));
        }}
      >
        <button type="submit" disabled={loading}>
          History
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/payments/${paymentRef}/refunds`, {
              method: 'POST',
              headers: { 'idempotency-key': idempotencyKey() },
              body: JSON.stringify({ reason: refundReason }),
            }),
          );
        }}
      >
        <label>
          Reason
          <input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Request refund
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function SupportPanel() {
  const { result, error, loading, call } = useCall();
  const [paymentRef, setPaymentRef] = useState('');
  const [refundRequestId, setRefundRequestId] = useState('');
  const [approveReason, setApproveReason] = useState('Valid refund');
  const [rejectReason, setRejectReason] = useState('Outside policy');
  const [stepUpToken, setStepUpToken] = useState('su_dev');
  const [customerId, setCustomerId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [nationalId, setNationalId] = useState('29001011234567');
  const [evidence, setEvidence] = useState('KYC docs verified');
  const [blockReason, setBlockReason] = useState('Suspicious activity');

  const stepUpHeaders = (): HeadersInit => ({
    'idempotency-key': idempotencyKey(),
    'x-step-up-token': stepUpToken,
  });

  return (
    <section>
      <h2>Support</h2>
      <label>
        Step-up token
        <input value={stepUpToken} onChange={(e) => setStepUpToken(e.target.value)} />
      </label>

      <h3>Unknown resolution</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/support/payments/${paymentRef}/resolution`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({ outcome: 'COMPLETED', evidence: 'Portal confirmed payment' }),
            }),
          );
        }}
      >
        <label>
          Payment ref
          <input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Resolve COMPLETED
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/support/payments/${paymentRef}/resolution`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({
                outcome: 'FAILED',
                evidence: 'Biller confirmed no transaction',
              }),
            }),
          );
        }}
      >
        <button type="submit" disabled={loading}>
          Resolve FAILED
        </button>
      </form>

      <h3>Refund decision</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/refunds/${refundRequestId}/approve`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({ reason: approveReason }),
            }),
          );
        }}
      >
        <label>
          Refund request id
          <input
            value={refundRequestId}
            onChange={(e) => setRefundRequestId(e.target.value)}
            required
          />
        </label>
        <label>
          Reason
          <input value={approveReason} onChange={(e) => setApproveReason(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Approve
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/refunds/${refundRequestId}/reject`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({ reason: rejectReason }),
            }),
          );
        }}
      >
        <label>
          Reason
          <input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Reject
        </button>
      </form>

      <h3>KYC upgrade</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/customers/${customerId}/verification`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({ nationalId, evidence }),
            }),
          );
        }}
      >
        <label>
          Customer id
          <input value={customerId} onChange={(e) => setCustomerId(e.target.value)} required />
        </label>
        <label>
          National ID
          <input value={nationalId} onChange={(e) => setNationalId(e.target.value)} required />
        </label>
        <label>
          Evidence
          <input value={evidence} onChange={(e) => setEvidence(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Upgrade tier
        </button>
      </form>

      <h3>Block / unblock</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/accounts/${accountId}/block`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({ reason: blockReason }),
            }),
          );
        }}
      >
        <label>
          Account id
          <input value={accountId} onChange={(e) => setAccountId(e.target.value)} required />
        </label>
        <label>
          Reason
          <input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Block
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/accounts/${accountId}/unblock`, {
              method: 'POST',
              headers: stepUpHeaders(),
              body: JSON.stringify({ reason: 'Cleared' }),
            }),
          );
        }}
      >
        <button type="submit" disabled={loading}>
          Unblock
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function AdminPanel() {
  const { result, error, loading, call } = useCall();
  const [billerId, setBillerId] = useState('');
  const [feeAmount, setFeeAmount] = useState('2.50');
  const [tier, setTier] = useState<'BASIC' | 'VERIFIED'>('BASIC');
  const [promoStatus, setPromoStatus] = useState<'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'DISABLED'>(
    'ACTIVE',
  );
  const [promoRate, setPromoRate] = useState('0');
  const [promotionId, setPromotionId] = useState('');
  const [billerName, setBillerName] = useState('Demo Biller');

  return (
    <section>
      <h2>Admin</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/fee-rules'));
        }}
      >
        <button type="submit" disabled={loading}>
          List fee rules
        </button>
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
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} required />
        </label>
        <label>
          Flat fee EGP
          <input value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Create fee rule
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/limit-rules'));
        }}
      >
        <button type="submit" disabled={loading}>
          List limit rules
        </button>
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
          <select value={tier} onChange={(e) => setTier(e.target.value as 'BASIC' | 'VERIFIED')}>
            <option value="BASIC">BASIC</option>
            <option value="VERIFIED">VERIFIED</option>
          </select>
        </label>
        <button type="submit" disabled={loading}>
          Create limit rule
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/promotions'));
        }}
      >
        <button type="submit" disabled={loading}>
          List promotions
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(async () => {
            const created = await api<{ promotionId: string }>('/admin/promotions', {
              method: 'POST',
              body: JSON.stringify({
                billerId,
                status: promoStatus,
                rateBps: Number(promoRate),
                effectiveFrom: new Date().toISOString(),
                effectiveTo: new Date(Date.now() + 7 * 86400000).toISOString(),
              }),
            });
            if (created.promotionId) setPromotionId(created.promotionId);
            return created;
          });
        }}
      >
        <label>
          Biller id
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} required />
        </label>
        <label>
          Status
          <select
            value={promoStatus}
            onChange={(e) =>
              setPromoStatus(e.target.value as 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'DISABLED')
            }
          >
            <option value="SCHEDULED">SCHEDULED</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="ENDED">ENDED</option>
            <option value="DISABLED">DISABLED</option>
          </select>
        </label>
        <label>
          Rate BPS
          <input value={promoRate} onChange={(e) => setPromoRate(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Create promotion
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/admin/promotions/${promotionId}`, {
              method: 'PATCH',
              body: JSON.stringify({ status: 'DISABLED' }),
            }),
          );
        }}
      >
        <label>
          Promotion id
          <input value={promotionId} onChange={(e) => setPromotionId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Disable promotion
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/billers'));
        }}
      >
        <button type="submit" disabled={loading}>
          List admin billers
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api('/admin/billers', {
              method: 'POST',
              body: JSON.stringify({
                name: billerName,
                category: 'UTILITIES',
                status: 'ACTIVE',
              }),
            }),
          );
        }}
      >
        <label>
          Name
          <input value={billerName} onChange={(e) => setBillerName(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Create biller
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/admin/billers/${billerId}`, {
              method: 'PATCH',
              body: JSON.stringify({ name: billerName }),
            }),
          );
        }}
      >
        <label>
          Biller id
          <input value={billerId} onChange={(e) => setBillerId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Update biller
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() =>
            api(`/admin/billers/${billerId}/disable`, {
              method: 'POST',
              body: JSON.stringify({ reason: 'Admin disable' }),
            }),
          );
        }}
      >
        <button type="submit" disabled={loading}>
          Disable biller
        </button>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/admin/analytics/daily-totals'));
        }}
      >
        <button type="submit" disabled={loading}>
          Daily totals
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function NotificationsPanel() {
  const { result, error, loading, call } = useCall();
  const [notificationId, setNotificationId] = useState('');

  return (
    <section>
      <h2>Notifications</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/notifications'));
        }}
      >
        <button type="submit" disabled={loading}>
          List notifications
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/notifications/${notificationId}`));
        }}
      >
        <label>
          Notification id
          <input
            value={notificationId}
            onChange={(e) => setNotificationId(e.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={loading}>
          Detail
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function ReconPanel() {
  const { result, error, loading, call } = useCall();
  const [runId, setRunId] = useState('');

  return (
    <section>
      <h2>Reconciliation</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/reconciliation/reports'));
        }}
      >
        <button type="submit" disabled={loading}>
          List reports
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/reconciliation/reports/${runId}`));
        }}
      >
        <label>
          Run id
          <input value={runId} onChange={(e) => setRunId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Report detail
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/reconciliation/discrepancies'));
        }}
      >
        <button type="submit" disabled={loading}>
          Discrepancies
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

function AuditPanel() {
  const { result, error, loading, call } = useCall();
  const [auditId, setAuditId] = useState('');

  return (
    <section>
      <h2>Audit</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api('/audit-records'));
        }}
      >
        <button type="submit" disabled={loading}>
          Search audit records
        </button>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => api(`/audit-records/${auditId}`));
        }}
      >
        <label>
          Audit id
          <input value={auditId} onChange={(e) => setAuditId(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          Detail
        </button>
      </form>
      <Output result={result} error={error} />
    </section>
  );
}

const visibleTabs = (principal: Principal | null, guest: boolean): Tab[] => {
  if (guest || !principal) {
    return ['auth', 'signup'];
  }
  if (principal.actorType === 'CUSTOMER' || principal.actorType === 'AGENT') {
    return ['wallet', 'billers', 'pay', 'payments', 'notifications', 'auth'];
  }
  if (principal.actorType === 'STAFF') {
    if (principal.role === 'ADMIN') {
      return ['admin', 'payments', 'support', 'notifications', 'recon', 'audit', 'auth'];
    }
    if (principal.role === 'AUDITOR') {
      return ['payments', 'notifications', 'recon', 'audit', 'auth'];
    }
    return ['payments', 'support', 'notifications', 'recon', 'audit', 'auth'];
  }
  return ['auth'];
};

export function App() {
  const [principal, setPrincipalState] = useState<Principal | null>(getPrincipal());
  const [tab, setTab] = useState<Tab>(principal ? visibleTabs(principal, false)[0]! : 'auth');
  const [suggestedLogin, setSuggestedLogin] = useState<string | null>(null);

  const guest = !principal;
  const tabs = visibleTabs(principal, guest);
  const active = tabs.includes(tab) ? tab : (tabs[0] ?? 'auth');

  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // Expired token: clear local state anyway.
    }
    clearAuth();
    setPrincipalState(null);
    setTab('auth');
  };

  return (
    <>
      <header className={principal ? 'bar' : undefined}>
        <h1>PayLink</h1>
        {principal ? (
          <>
            <span className="who">
              {principal.actorType}
              {principal.role ? ` / ${principal.role}` : ''}
            </span>
            <button type="button" onClick={() => void logout()}>
              Log out
            </button>
          </>
        ) : null}
      </header>
      <nav>
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            onClick={() => setTab(id)}
          >
            {TABS.find((entry) => entry.id === id)?.label ?? id}
          </button>
        ))}
      </nav>
      <main>
        {suggestedLogin && guest ? (
          <p className="hint">
            Registered. Log in as <code>{suggestedLogin}</code>.
          </p>
        ) : null}
        {active === 'auth' ? (
          <AuthPanel
            onAuthenticated={(next) => {
              setPrincipal(next);
              setPrincipalState(next);
              setTab(visibleTabs(next, false)[0] ?? 'payments');
            }}
          />
        ) : null}
        {active === 'signup' ? (
          <SignupPanel
            onRegistered={(email) => {
              setSuggestedLogin(email);
              setTab('auth');
            }}
          />
        ) : null}
        {active === 'wallet' ? <WalletPanel /> : null}
        {active === 'billers' ? <BillersPanel /> : null}
        {active === 'pay' ? <PayPanel /> : null}
        {active === 'payments' ? <PaymentsPanel /> : null}
        {active === 'support' ? <SupportPanel /> : null}
        {active === 'admin' ? <AdminPanel /> : null}
        {active === 'notifications' ? <NotificationsPanel /> : null}
        {active === 'recon' ? <ReconPanel /> : null}
        {active === 'audit' ? <AuditPanel /> : null}
      </main>
    </>
  );
}
