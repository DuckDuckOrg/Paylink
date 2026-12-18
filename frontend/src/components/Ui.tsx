import { useCallback, useState } from 'react';
import { ApiError, api } from '../api';
import type { OtpChallenge, StepUpAction, StepUpToken } from '../types';

export function useApiAction<T = unknown>() {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(
    async <R = T>(fn: () => Promise<R>, successMessage?: string): Promise<R | null> => {
      setError(null);
      setSuccess(null);
      setLoading(true);
      try {
        const result = await fn();
        setData(result as unknown as T);
        if (successMessage) setSuccess(successMessage);
        return result;
      } catch (caught) {
        if (caught instanceof ApiError) {
          const codeTag = caught.code ? `[${caught.code}] ` : '';
          setError(`${caught.status} ${codeTag}${caught.detail}`);
        } else if (caught instanceof Error) {
          setError(caught.message);
        } else {
          setError(String(caught));
        }
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const clear = useCallback(() => {
    setError(null);
    setSuccess(null);
  }, []);

  return { data, error, success, loading, run, clear, setData, setError, setSuccess };
}

export function StatusAlert({ error, success }: { error: string | null; success?: string | null }) {
  return (
    <>
      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}
      {success ? (
        <div className="alert alert-success" role="status">
          {success}
        </div>
      ) : null}
    </>
  );
}

export function JsonDetails({ data, label = 'API Response' }: { data: unknown; label?: string }) {
  if (data === null || data === undefined) return null;
  return (
    <details className="json-details">
      <summary>{label}</summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </details>
  );
}

export function PasswordInput({
  label = 'Password',
  value,
  onChange,
  required = false,
  minLength,
  placeholder,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  minLength?: number;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label>
      {label}
      <span className="password-field">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          minLength={minLength}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="btn-ghost"
          onClick={() => setVisible((current) => !current)}
          aria-pressed={visible}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </span>
    </label>
  );
}

export function Badge({ value }: { value: string }) {
  const upper = value.toUpperCase();
  const variant =
    upper === 'COMPLETED' ||
    upper === 'ACTIVE' ||
    upper === 'VERIFIED' ||
    upper === 'SENT' ||
    upper === 'APPROVED' ||
    upper === 'RESOLVED'
      ? 'badge-ok'
      : upper === 'FAILED' ||
          upper === 'REJECTED' ||
          upper === 'BLOCKED' ||
          upper === 'FROZEN' ||
          upper === 'DISABLED' ||
          upper === 'UNDELIVERED' ||
          upper === 'OPEN'
        ? 'badge-danger'
        : upper === 'UNKNOWN' ||
            upper === 'PENDINGBATCH' ||
            upper === 'REFUNDREQUESTED' ||
            upper === 'PENDING' ||
            upper === 'REQUESTED' ||
            upper === 'SCHEDULED'
          ? 'badge-warn'
          : 'badge-neutral';

  return <span className={`badge ${variant}`}>{value}</span>;
}

export function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function StepUpWidget({
  actions,
  activeToken,
  onToken,
}: {
  actions: readonly StepUpAction[];
  activeToken: StepUpToken | null;
  onToken: (token: StepUpToken | null) => void;
}) {
  const [selectedAction, setSelectedAction] = useState<StepUpAction>(actions[0]!);
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [otp, setOtp] = useState('');
  const { error, success, loading, run } = useApiAction();

  return (
    <div className="card step-up-card">
      <div className="card-header">
        <div>
          <h3>Step-Up 2FA Authorization</h3>
          <p className="hint">
            Privileged actions require a short-lived step-up token bound to the specific action.
          </p>
        </div>
        {activeToken ? (
          <div className="step-up-active">
            <Badge value={activeToken.action} />
            <span className="mono small">expires {formatTime(activeToken.expiresAt)}</span>
            <button type="button" className="btn-ghost" onClick={() => onToken(null)}>
              Clear
            </button>
          </div>
        ) : null}
      </div>

      <div className="row-wrap">
        <label>
          Action
          <select
            value={selectedAction}
            onChange={(e) => {
              setSelectedAction(e.target.value as StepUpAction);
              setChallenge(null);
              setOtp('');
            }}
          >
            {actions.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn-secondary"
          disabled={loading}
          onClick={() =>
            void run(async () => {
              const res = await api<OtpChallenge>('/auth/step-up/challenge', {
                method: 'POST',
                body: JSON.stringify({ action: selectedAction }),
              });
              setChallenge(res);
              if (res.devOtp) setOtp(res.devOtp);
              return res;
            }, `Step-up OTP issued for ${selectedAction}`)
          }
        >
          1. Request Step-Up OTP
        </button>

        <label>
          6-digit OTP
          <input
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            placeholder="123456"
            pattern="\d{6}"
            maxLength={6}
          />
        </label>
        <button
          type="button"
          className="btn-primary"
          disabled={loading || !/^\d{6}$/.test(otp)}
          onClick={() =>
            void run(async () => {
              const issued = await api<StepUpToken>('/auth/step-up', {
                method: 'POST',
                body: JSON.stringify({ action: selectedAction, otp }),
              });
              onToken(issued);
              setChallenge(null);
              setOtp('');
              return issued;
            }, `Step-up token ready for ${selectedAction}`)
          }
        >
          2. Verify &amp; Unlock
        </button>
      </div>

      {challenge?.devOtp ? (
        <div className="dev-otp-box">
          <span>
            Dev OTP (auto-filled): <code>{challenge.devOtp}</code>
          </span>
        </div>
      ) : null}

      <StatusAlert error={error} success={success} />
    </div>
  );
}
