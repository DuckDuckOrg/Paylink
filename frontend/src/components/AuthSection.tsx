import { useEffect, useState } from 'react';
import { api, getRefreshToken, setTokens } from '../api';
import type { CustomerView, OtpChallenge, Principal, TokenPair } from '../types';
import { Badge, JsonDetails, PasswordInput, StatusAlert, formatTime, useApiAction } from './Ui';

export function LoginPanel({
  suggestedUsername,
  onAuthenticated,
  onSwitchToSignup,
}: {
  suggestedUsername: string | null;
  onAuthenticated: (pair: TokenPair) => void;
  onSwitchToSignup: () => void;
}) {
  const [username, setUsername] = useState(suggestedUsername ?? '');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [otp, setOtp] = useState('');
  const { data, error, success, loading, run } = useApiAction();

  useEffect(() => {
    if (suggestedUsername) {
      setUsername(suggestedUsername);
      setChallenge(null);
      setOtp('');
    }
  }, [suggestedUsername]);

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Sign In</h2>
          <p className="hint">
            Enter your PayLink credentials (<code>&#123;phone&#125;@paylink.local</code> for
            customers, or staff/agent email) and verify the 2FA OTP.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={onSwitchToSignup}>
          New customer? Register
        </button>
      </div>

      <form
        className="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const res = await api<OtpChallenge>('/auth/login', {
              method: 'POST',
              body: JSON.stringify({ username, password }),
            });
            setChallenge(res);
            if (res.devOtp) setOtp(res.devOtp);
            return res;
          }, 'OTP challenge created. Enter the 6-digit code below.');
        }}
      >
        <label>
          Username (email)
          <input
            type="email"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="01012345678@paylink.local"
            required
          />
        </label>
        <PasswordInput value={password} onChange={setPassword} required minLength={8} />
        <button type="submit" className="btn-primary" disabled={loading}>
          Start Login
        </button>
      </form>

      {challenge ? (
        <div className="sub-card">
          <h3>Verify Login OTP</h3>
          {challenge.devOtp ? (
            <div className="dev-otp-box">
              <span>
                Dev OTP (auto-filled): <code>{challenge.devOtp}</code>
              </span>
            </div>
          ) : null}
          <form
            className="form-row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const pair = await api<TokenPair>('/auth/otp/verify', {
                  method: 'POST',
                  body: JSON.stringify({ challengeId: challenge.challengeId, otp }),
                });
                setTokens(pair.accessToken, pair.refreshToken);
                onAuthenticated(pair);
                return pair;
              }, 'Authenticated');
            }}
          >
            <label>
              Challenge ID
              <input value={challenge.challengeId} readOnly />
            </label>
            <label>
              6-digit OTP
              <input
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                pattern="\d{6}"
                maxLength={6}
                required
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Verify &amp; Sign In
            </button>
          </form>
        </div>
      ) : null}

      <StatusAlert error={error} success={success} />
      <JsonDetails data={data} />
    </section>
  );
}

export function SignupPanel({
  onRegistered,
  onSwitchToLogin,
}: {
  onRegistered: (email: string, customer: CustomerView) => void;
  onSwitchToLogin: () => void;
}) {
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [password, setPassword] = useState('');
  const { data, error, success, loading, run } = useApiAction<CustomerView>();

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Customer Registration</h2>
          <p className="hint">
            Creates your PayLink customer account (BASIC tier) and EGP wallet. Login email is{' '}
            <code>&#123;phone&#125;@paylink.local</code>.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={onSwitchToLogin}>
          Already registered? Sign In
        </button>
      </div>

      <form
        className="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const customer = await api<CustomerView>('/customers', {
              method: 'POST',
              body: JSON.stringify({ phone, password, fullName, nationalId }),
            });
            onRegistered(`${customer.phone}@paylink.local`, customer);
            return customer;
          }, 'Registration complete! Proceed to Sign In.');
        }}
      >
        <label>
          Phone (11 digits, starts with 01)
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01012345678"
            pattern="01[0-9]{9}"
            required
          />
        </label>
        <label>
          Full name
          <input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Nour Adel"
            minLength={3}
            maxLength={120}
            required
          />
        </label>
        <label>
          National ID (14 digits)
          <input
            value={nationalId}
            onChange={(e) => setNationalId(e.target.value)}
            placeholder="29001011234567"
            pattern="[0-9]{14}"
            required
          />
        </label>
        <PasswordInput value={password} onChange={setPassword} required minLength={8} />
        <button type="submit" className="btn-primary" disabled={loading}>
          Create Account
        </button>
      </form>

      <StatusAlert error={error} success={success} />
      <JsonDetails data={data} />
    </section>
  );
}

export function SessionPanel({
  principal,
  onPrincipalUpdated,
}: {
  principal: Principal;
  onPrincipalUpdated: (next: Principal) => void;
}) {
  const [refreshTokenInput, setRefreshTokenInput] = useState(getRefreshToken() ?? '');
  const { data, error, success, loading, run } = useApiAction();

  return (
    <section className="card">
      <h2>Session &amp; Token Management</h2>

      <div className="kv-grid">
        <div>
          <span className="kv-label">Actor ID</span>
          <code className="mono">{principal.actorId}</code>
        </div>
        <div>
          <span className="kv-label">Actor Type / Role</span>
          <span>
            {principal.actorType}
            {principal.role ? ` / ${principal.role}` : ''}
          </span>
        </div>
        <div>
          <span className="kv-label">Account Status</span>
          <Badge value={principal.accountStatus} />
        </div>
        <div>
          <span className="kv-label">Session ID</span>
          <code className="mono">{principal.sessionId ?? '—'}</code>
        </div>
      </div>

      <div className="row-wrap" style={{ marginTop: '1rem' }}>
        <button
          type="button"
          className="btn-secondary"
          disabled={loading}
          onClick={() =>
            void run(async () => {
              const me = await api<Principal>('/auth/me');
              onPrincipalUpdated(me);
              return me;
            }, 'Session verified via GET /auth/me')
          }
        >
          Verify Session (/auth/me)
        </button>

        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const pair = await api<TokenPair>('/auth/token/refresh', {
                method: 'POST',
                body: JSON.stringify({ refreshToken: refreshTokenInput }),
              });
              setTokens(pair.accessToken, pair.refreshToken);
              setRefreshTokenInput(pair.refreshToken);
              onPrincipalUpdated(pair.principal);
              return {
                expiresAt: pair.expiresAt,
                sessionId: pair.principal.sessionId,
                refreshedAt: formatTime(new Date().toISOString()),
              };
            }, 'Access & refresh tokens rotated (single-use refresh token)');
          }}
        >
          <label>
            Refresh token
            <input
              value={refreshTokenInput}
              onChange={(e) => setRefreshTokenInput(e.target.value)}
              minLength={16}
              required
            />
          </label>
          <button type="submit" className="btn-primary" disabled={loading}>
            Rotate Token
          </button>
        </form>
      </div>

      <StatusAlert error={error} success={success} />
      <JsonDetails data={data} />
    </section>
  );
}
