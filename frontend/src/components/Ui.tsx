import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api, idempotencyKey } from '../api';
import type { OtpChallenge, StepUpAction, StepUpToken } from '../types';

/**
 * Plain-English labels for API codes. The raw code always stays available in
 * the badge title and in JsonDetails, so nothing is hidden from an operator.
 */
const FRIENDLY_LABELS: Record<string, string> = {
  // payments
  INITIATED: 'Started',
  FUNDSHELD: 'Funds held',
  SENTTOBILLER: 'Sent to biller',
  UNKNOWN: 'Needs check',
  PENDINGBATCH: 'Waiting for batch',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  REFUNDREQUESTED: 'Refund requested',
  REFUNDED: 'Refunded',
  REJECTED: 'Rejected',
  // notifications
  PENDING: 'Queued',
  SENT: 'Sent',
  UNDELIVERED: 'Not delivered',
  SMS: 'SMS',
  PUSH: 'Push notification',
  // common statuses
  ACTIVE: 'Active',
  DISABLED: 'Disabled',
  FROZEN: 'Frozen',
  BLOCKED: 'Blocked',
  SCHEDULED: 'Scheduled',
  ENDED: 'Ended',
  BASIC: 'Basic account',
  VERIFIED: 'Verified account',
  RUNNING: 'Running',
  OPEN: 'Open',
  RESOLVED: 'Resolved',
  REQUESTED: 'Requested',
  APPROVED: 'Approved',
  // reconciliation
  MISSING: 'Missing',
  AMOUNT_MISMATCH: 'Amount mismatch',
  STATUS_MISMATCH: 'Status mismatch',
  STALE_SUCCESS: 'Stale success',
  LATE_CAPTURE: 'Late capture',
  // catalog / wallet
  REST_JSON: 'Live API',
  SOAP_XML: 'SOAP API',
  ASYNC_REST: 'Async API',
  CSV_BATCH: 'Batch file',
  REAL_TIME: 'Real time',
  BATCH: 'Batch',
  CUSTOMER_WALLET: 'Customer wallet',
  AGENT_FLOAT: 'Agent float',
  // ledger
  TOPUP: 'Top up',
  HOLD: 'Hold',
  HOLD_RELEASE: 'Hold release',
  SETTLEMENT: 'Settlement',
  FEE: 'Fee',
  COMMISSION: 'Commission',
  COMMISSION_REVERSAL: 'Commission reversal',
  REFUND: 'Refund',
  DEBIT: 'Debit',
  CREDIT: 'Credit',
  PRINCIPAL: 'Principal',
  // step-up actions
  REFUND_APPROVE: 'Refund approve',
  REFUND_REJECT: 'Refund reject',
  PAYMENT_RESOLVE: 'Payment resolve',
  ACCOUNT_BLOCK: 'Account block',
  ACCOUNT_UNBLOCK: 'Account unblock',
  CUSTOMER_VERIFY: 'Customer verify',
  FEE_RULE_CREATE: 'Fee rule create',
  PROMOTION_CREATE: 'Promotion create',
  PROMOTION_UPDATE: 'Promotion update',
  LIMIT_RULE_CREATE: 'Limit rule create',
};

/** Known code -> plain label; unknown code is humanized, never hidden. */
export function friendlyLabel(value: string): string {
  const known = FRIENDLY_LABELS[value.toUpperCase()];
  if (known) return known;
  const words = value.replace(/_/g, ' ').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function useApiAction<T = unknown>(options: {
  onError?: (error: unknown) => void;
} = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const onErrorRef = useRef(options.onError);
  onErrorRef.current = options.onError;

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
        onErrorRef.current?.(caught);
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

  return (
    <span className={`badge ${variant}`} title={value} data-code={value}>
      {friendlyLabel(value)}
    </span>
  );
}

export function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** Cairo wall-clock rendering for a datetime-local value, without changing it. */
export function cairoHint(localValue: string): string {
  if (!localValue) return '';
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', { timeZone: 'Africa/Cairo' });
}

/** ISO instant -> value accepted by `<input type="datetime-local">` (browser local). */
export function toLocalDateTimeInputFromIso(iso?: string | null, offsetMs = 0): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + offsetMs);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Copies a value and says so; the full value stays in the title. */
export function CopyValue({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <span className="copy-value">
      {label ? <span className="kv-label">{label}</span> : null}
      <code className="mono" title={value}>
        {value}
      </code>
      <button
        type="button"
        className="btn-ghost btn-copy"
        onClick={() => void copy()}
        title={`Copy ${value}`}
        aria-label={`Copy ${value}`}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}

export function FieldHint({ children }: { children: ReactNode }) {
  return <span className="field-hint">{children}</span>;
}

const MONEY = /^\d{1,12}\.\d{2}$/;

/**
 * String-only money normalization. Never goes through Number: EGP is exact.
 * Returns null when the text cannot be a two-place amount.
 */
export function normalizeMoney(raw: string): string | null {
  const text = raw.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const normalized = `${whole}.${fraction.padEnd(2, '0')}`;
  return MONEY.test(normalized) ? normalized : null;
}

/** Exact EGP comparison without floating point; null when either side is malformed. */
export function moneyToHalalas(value: string): bigint | null {
  const normalized = normalizeMoney(value);
  if (!normalized) return null;
  const [whole, fraction] = normalized.split('.');
  return BigInt(whole!) * 100n + BigInt(fraction!);
}

/** EGP text input: formats on blur, keeps invalid text visible with a hint. */
export function MoneyInput({
  value,
  onChange,
  required = false,
  placeholder = '0.00',
  title = 'EGP with exactly two decimals',
}: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  title?: string;
}) {
  const invalid = value !== '' && normalizeMoney(value) === null;
  return (
    <>
      <input
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          const normalized = normalizeMoney(value);
          if (normalized) onChange(normalized);
        }}
        pattern="[0-9]{1,12}[.][0-9]{2}"
        placeholder={placeholder}
        required={required}
        title={title}
        aria-invalid={invalid}
      />
      <FieldHint>
        {invalid
          ? 'Use EGP with exactly two decimals, e.g. 2.50.'
          : 'EGP, two decimals. Formatted on blur.'}
      </FieldHint>
    </>
  );
}

export interface PickerOption {
  value: string;
  label: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Searchable native datalist plus free text: a UUID can always be pasted, so a
 * picker never removes an escape hatch.
 */
export function EntityPicker({
  value,
  onChange,
  options,
  onSearch,
  placeholder = 'Search or paste a UUID',
  required = false,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: PickerOption[];
  onSearch?: (query: string) => void | Promise<void>;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const listId = useId();
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!onSearch || UUID.test(value)) return;
    const timer = setTimeout(() => void onSearch(value), 300);
    return () => clearTimeout(timer);
  }, [value, onSearch]);

  const invalid = value !== '' && !UUID.test(value);

  return (
    <>
      <input
        list={listId}
        value={value}
        onChange={(event) => onChange(event.target.value.trim())}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-invalid={invalid}
        title="Pick from the list or paste the full UUID"
      />
      <datalist id={listId}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </datalist>
      {invalid ? (
        <FieldHint>Not a UUID. Pick an entry or paste the full id.</FieldHint>
      ) : selected ? (
        <FieldHint>{selected.label}</FieldHint>
      ) : null}
    </>
  );
}

/** Step-up headers for one action, with expiry checked before the request. */
export function stepUpHeaders(
  stepUp: StepUpToken | null,
  action: StepUpAction,
): { headers: Record<string, string> } | { error: string } {
  if (!stepUp || stepUp.action !== action) {
    return {
      error: `2FA needed for ${friendlyLabel(action)}. Request it in the Step-Up panel above.`,
    };
  }
  if (new Date(stepUp.expiresAt).getTime() <= Date.now()) {
    return { error: `2FA for ${friendlyLabel(action)} expired. Request a new code.` };
  }
  return {
    headers: {
      'idempotency-key': idempotencyKey(),
      'x-step-up-token': stepUp.stepUpToken,
    },
  };
}

/** Per-form 2FA state: unlocked, expired or locked, with a shortcut to request it. */
export function StepUpChip({
  action,
  token,
  onRequest,
}: {
  action: StepUpAction;
  token: StepUpToken | null;
  onRequest?: () => void;
}) {
  const sameAction = token?.action === action;
  const active = sameAction && new Date(token.expiresAt).getTime() > Date.now();
  const expired = sameAction && !active;

  return (
    <span
      className={`step-up-chip ${active ? 'step-up-chip-ok' : 'step-up-chip-locked'}`}
      title={action}
      data-code={action}
    >
      {active
        ? `2FA unlocked: ${friendlyLabel(action)} · expires ${formatTime(token.expiresAt)}`
        : expired
          ? `2FA expired: ${friendlyLabel(action)}`
          : `2FA needed: ${friendlyLabel(action)}`}
      {!active && onRequest ? (
        <button type="button" className="btn-ghost" onClick={onRequest}>
          Unlock
        </button>
      ) : null}
    </span>
  );
}

export function StepUpWidget({
  actions,
  activeToken,
  onToken,
  selectedAction,
  onSelectAction,
}: {
  actions: readonly StepUpAction[];
  activeToken: StepUpToken | null;
  onToken: (token: StepUpToken | null) => void;
  selectedAction?: StepUpAction;
  onSelectAction?: (action: StepUpAction) => void;
}) {
  const [internalAction, setInternalAction] = useState<StepUpAction>(actions[0]!);
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [otp, setOtp] = useState('');
  const { error, success, loading, run } = useApiAction();
  const action = selectedAction ?? internalAction;
  const activeExpired =
    activeToken !== null && new Date(activeToken.expiresAt).getTime() <= Date.now();

  const chooseAction = (next: StepUpAction) => {
    onSelectAction?.(next);
    if (selectedAction === undefined) setInternalAction(next);
    setChallenge(null);
    setOtp('');
  };

  return (
    <div className="card step-up-card">
      <div className="card-header">
        <div>
          <h3>Step-Up 2FA Authorization</h3>
          <p className="hint">
            One short-lived token unlocks one action and is used once. Pick the action, verify,
            then submit that form.
          </p>
        </div>
        {activeToken ? (
          <div className={`step-up-active ${activeExpired ? 'step-up-expired' : ''}`}>
            <Badge value={activeToken.action} />
            <span className="mono small">
              {activeExpired ? 'expired' : 'expires'} {formatTime(activeToken.expiresAt)}
            </span>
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
            value={action}
            onChange={(event) => chooseAction(event.target.value as StepUpAction)}
          >
            {actions.map((item) => (
              <option key={item} value={item}>
                {friendlyLabel(item)} ({item})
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
                body: JSON.stringify({ action }),
              });
              setChallenge(res);
              if (res.devOtp) setOtp(res.devOtp);
              return res;
            }, `Step-up OTP issued for ${friendlyLabel(action)}`)
          }
        >
          1. Request Step-Up OTP
        </button>

        <label>
          6-digit OTP
          <input
            value={otp}
            onChange={(event) => setOtp(event.target.value)}
            placeholder="123456"
            pattern="[0-9]{6}"
            maxLength={6}
            inputMode="numeric"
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
                body: JSON.stringify({ action, otp }),
              });
              onToken(issued);
              setChallenge(null);
              setOtp('');
              return issued;
            }, `Step-up token ready for ${friendlyLabel(action)}`)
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
