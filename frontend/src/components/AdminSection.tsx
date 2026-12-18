import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery, idempotencyKey } from '../api';
import {
  BILLER_PROTOCOLS,
  FEE_FORMULA_TYPES,
  FIELD_DATA_TYPES,
  PROMOTION_STATUSES,
  SETTLEMENT_CYCLES,
  VERIFICATION_TIERS,
  type Biller,
  type BillerProtocol,
  type DailyTotalsView,
  type FeeFormulaType,
  type FeeRuleView,
  type FieldDataType,
  type LimitRuleView,
  type PageResponse,
  type Principal,
  type PromotionStatus,
  type PromotionView,
  type ServiceField,
  type SettlementCycle,
  type StepUpAction,
  type StepUpToken,
  type VerificationTier,
} from '../types';
import { Badge, JsonDetails, StatusAlert, StepUpWidget, formatTime, useApiAction } from './Ui';

const ADMIN_STEP_UP_ACTIONS: readonly StepUpAction[] = [
  'FEE_RULE_CREATE',
  'PROMOTION_CREATE',
  'PROMOTION_UPDATE',
  'LIMIT_RULE_CREATE',
];

function todayCairo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
}

function toLocalDateTimeInput(offsetMs = 0): string {
  const d = new Date(Date.now() + offsetMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminSection({ principal }: { principal: Principal }) {
  const isAdmin = principal.actorType === 'STAFF' && principal.role === 'ADMIN';
  const [stepUp, setStepUp] = useState<StepUpToken | null>(null);

  // Billers (Admin only)
  const [billers, setBillers] = useState<Biller[]>([]);
  const [includeDisabled, setIncludeDisabled] = useState(true);
  const [selectedBillerId, setSelectedBillerId] = useState('');
  const [inspectedFields, setInspectedFields] = useState<ServiceField[] | null>(null);

  // Create biller form
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newProtocol, setNewProtocol] = useState<BillerProtocol>('REST_JSON');
  const [newAdapterKey, setNewAdapterKey] = useState('electroco');
  const [newTimeoutMs, setNewTimeoutMs] = useState('10000');
  const [newCycle, setNewCycle] = useState<SettlementCycle>('REAL_TIME');
  const [svcCode, setSvcCode] = useState('');
  const [svcName, setSvcName] = useState('');
  const [fieldName, setFieldName] = useState('');
  const [fieldType, setFieldType] = useState<FieldDataType>('STRING');
  const [fieldRegex, setFieldRegex] = useState('');

  // Update biller form
  const [editBillerId, setEditBillerId] = useState('');
  const [editName, setEditName] = useState('');
  const [editTimeoutMs, setEditTimeoutMs] = useState('10000');
  const [editEnabled, setEditEnabled] = useState(true);

  // Fee rules
  const [feeRules, setFeeRules] = useState<FeeRuleView[]>([]);
  const [feeBillerId, setFeeBillerId] = useState('');
  const [formulaType, setFormulaType] = useState<FeeFormulaType>('FLAT');
  const [flatAmountEgp, setFlatAmountEgp] = useState('2.50');
  const [rateBps, setRateBps] = useState('150');
  const [tierThresholdEgp, setTierThresholdEgp] = useState('100.00');
  const [minFeeEgp, setMinFeeEgp] = useState('');
  const [maxFeeEgp, setMaxFeeEgp] = useState('');

  // Promotions
  const [promotions, setPromotions] = useState<PromotionView[]>([]);
  const [promoBillerId, setPromoBillerId] = useState('');
  const [promoName, setPromoName] = useState('Seasonal Waiver');
  const [promoOverrideEgp, setPromoOverrideEgp] = useState('0.00');
  const [promoStartsAt, setPromoStartsAt] = useState(() => toLocalDateTimeInput(5 * 60_000));
  const [promoEndsAt, setPromoEndsAt] = useState(() => toLocalDateTimeInput(7 * 86_400_000));
  const [patchPromoId, setPatchPromoId] = useState('');
  const [patchPromoStatus, setPatchPromoStatus] = useState<PromotionStatus>('DISABLED');

  // Limit rules
  const [limitRules, setLimitRules] = useState<LimitRuleView[]>([]);
  const [limitTier, setLimitTier] = useState<VerificationTier>('BASIC');
  const [minPayEgp, setMinPayEgp] = useState('5.00');
  const [maxPayEgp, setMaxPayEgp] = useState('10000.00');
  const [singleCapEgp, setSingleCapEgp] = useState('5000.00');
  const [dailyAllowEgp, setDailyAllowEgp] = useState('5000.00');

  // Analytics
  const [analyticsDate, setAnalyticsDate] = useState(todayCairo);
  const [analyticsBillerId, setAnalyticsBillerId] = useState('');
  const [dailyTotals, setDailyTotals] = useState<DailyTotalsView | null>(null);

  const { data, error, success, loading, run, setError } = useApiAction();

  const requireStepUp = (action: StepUpAction): Record<string, string> | null => {
    if (!stepUp || stepUp.action !== action) {
      setError(`Step-Up token for ${action} is required. Complete Step-Up 2FA at the top first.`);
      return null;
    }
    return {
      'idempotency-key': idempotencyKey(),
      'x-step-up-token': stepUp.stepUpToken,
    };
  };

  const loadBillers = useCallback(
    async (withDisabled = includeDisabled) => {
      if (!isAdmin) return null;
      const qs = buildQuery({ includeDisabled: withDisabled });
      const res = await api<PageResponse<Biller>>(`/billers${qs}`);
      setBillers(res.items);
      if (res.items[0] && !selectedBillerId) {
        const first = res.items[0];
        setSelectedBillerId(first.billerId);
        setEditBillerId(first.billerId);
        setEditName(first.name);
        setEditTimeoutMs(String(first.timeoutMs));
        setEditEnabled(first.enabled);
        setFeeBillerId((prev) => prev || first.billerId);
        setPromoBillerId((prev) => prev || first.billerId);
      }
      return res;
    },
    [isAdmin, includeDisabled, selectedBillerId],
  );

  const loadFeeRules = useCallback(async () => {
    const res = await api<PageResponse<FeeRuleView>>('/admin/fee-rules?limit=50');
    setFeeRules(res.items);
    return res;
  }, []);

  const loadPromotions = useCallback(async () => {
    const res = await api<PageResponse<PromotionView>>('/admin/promotions?limit=50');
    setPromotions(res.items);
    if (res.items[0] && !patchPromoId) {
      setPatchPromoId(res.items[0].promotionId);
    }
    return res;
  }, [patchPromoId]);

  const loadLimitRules = useCallback(async () => {
    const res = await api<PageResponse<LimitRuleView>>('/admin/limit-rules?limit=50');
    setLimitRules(res.items);
    return res;
  }, []);

  const loadDailyTotals = useCallback(async () => {
    const qs = buildQuery({ date: analyticsDate, billerId: analyticsBillerId });
    const res = await api<DailyTotalsView>(`/admin/analytics/daily-totals${qs}`);
    setDailyTotals(res);
    return res;
  }, [analyticsDate, analyticsBillerId]);

  useEffect(() => {
    void run(async () => {
      await Promise.all([
        isAdmin ? loadBillers() : Promise.resolve(null),
        loadFeeRules(),
        loadPromotions(),
        loadLimitRules(),
        loadDailyTotals(),
      ]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  return (
    <div className="stack">
      {isAdmin ? (
        <StepUpWidget actions={ADMIN_STEP_UP_ACTIONS} activeToken={stepUp} onToken={setStepUp} />
      ) : (
        <div className="alert alert-info">
          Auditor read-only view: you can inspect Fee Rules, Promotions, Limit Rules, and Daily Totals Analytics.
        </div>
      )}
      <StatusAlert error={error} success={success} />

      {/* Analytics */}
      <section className="card">
        <div className="card-header">
          <h2>Daily Totals Analytics</h2>
          <form
            className="form-row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(loadDailyTotals, 'Daily totals updated');
            }}
          >
            <label>
              Cairo Business Date *
              <input
                type="date"
                value={analyticsDate}
                onChange={(e) => setAnalyticsDate(e.target.value)}
                required
              />
            </label>
            <label>
              Biller ID (optional)
              <input
                value={analyticsBillerId}
                onChange={(e) => setAnalyticsBillerId(e.target.value)}
                placeholder="All billers"
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Query Totals
            </button>
          </form>
        </div>

        {dailyTotals ? (
          <div className="stats-grid">
            <div className="stat-box">
              <span className="stat-label">Completed Payments</span>
              <strong className="stat-value">{dailyTotals.paymentCount}</strong>
              <span className="mono small">{dailyTotals.paymentAmountEgp} EGP</span>
            </div>
            <div className="stat-box">
              <span className="stat-label">Fees Collected</span>
              <strong className="stat-value">{dailyTotals.feeEgp} EGP</strong>
            </div>
            <div className="stat-box">
              <span className="stat-label">Agent Commission</span>
              <strong className="stat-value">{dailyTotals.commissionEgp} EGP</strong>
            </div>
            <div className="stat-box">
              <span className="stat-label">Failures / Rejected</span>
              <strong className="stat-value">{dailyTotals.failureCount}</strong>
              <span className="mono small">{dailyTotals.failureAmountEgp} EGP</span>
            </div>
          </div>
        ) : null}
      </section>

      {/* Billers Management (Admin only) */}
      {isAdmin ? (
        <section className="card">
          <div className="card-header">
            <h2>Biller Catalog Management</h2>
            <div className="row-wrap">
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={includeDisabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIncludeDisabled(next);
                    void run(() => loadBillers(next));
                  }}
                />
                Include disabled
              </label>
              <button
                type="button"
                className="btn-secondary"
                disabled={loading}
                onClick={() => void run(loadBillers, 'Admin billers refreshed')}
              >
                Refresh Billers
              </button>
            </div>
          </div>

          {billers.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    <th>Protocol</th>
                    <th>Cycle</th>
                    <th>Status</th>
                    <th>Biller ID</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {billers.map((b) => (
                    <tr
                      key={b.billerId}
                      className={b.billerId === editBillerId ? 'row-selected' : undefined}
                    >
                      <td className="mono">{b.code}</td>
                      <td>{b.name}</td>
                      <td>{b.protocol}</td>
                      <td>{b.settlementCycle}</td>
                      <td>
                        <Badge value={b.enabled ? 'ACTIVE' : 'DISABLED'} />
                      </td>
                      <td className="mono">{b.billerId}</td>
                      <td className="row-wrap">
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => {
                            setEditBillerId(b.billerId);
                            setEditName(b.name);
                            setEditTimeoutMs(String(b.timeoutMs));
                            setEditEnabled(b.enabled);
                            setFeeBillerId(b.billerId);
                            setPromoBillerId(b.billerId);
                          }}
                        >
                          Select
                        </button>
                        {b.services[0] ? (
                          <button
                            type="button"
                            className="btn-ghost"
                            disabled={loading}
                            onClick={() =>
                              void run(async () => {
                                const res = await api<{ items: ServiceField[] }>(
                                  `/billers/${encodeURIComponent(b.billerId)}/services/${encodeURIComponent(b.services[0]!.serviceId)}/fields`,
                                );
                                setInspectedFields(res.items);
                                return res;
                              }, `Loaded fields for ${b.code}`)
                            }
                          >
                            Fields
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">No billers yet. Create one below.</p>
          )}

          {inspectedFields ? (
            <div className="sub-card">
              <h3>Service Input Fields</h3>
              <ul className="clean-list">
                {inspectedFields.map((f) => (
                  <li key={f.fieldId}>
                    <code className="mono">{f.fieldName}</code> ({f.dataType})
                    {f.required ? ' · required' : ' · optional'}
                    {f.validationRegex ? ` · regex: ${f.validationRegex}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="two-col" style={{ marginTop: '1rem' }}>
            <div className="sub-card">
              <div className="card-header">
                <h3>Create Biller</h3>
              </div>
              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const created = await api<Biller>('/admin/billers', {
                      method: 'POST',
                      headers: { 'idempotency-key': idempotencyKey() },
                      body: JSON.stringify({
                        code: newCode,
                        name: newName,
                        protocol: newProtocol,
                        adapterKey: newAdapterKey,
                        timeoutMs: Number(newTimeoutMs),
                        settlementCycle: newCycle,
                        services: [
                          {
                            code: svcCode,
                            name: svcName,
                            enabled: true,
                            fields: [
                              {
                                fieldName,
                                dataType: fieldType,
                                required: true,
                                ...(fieldRegex ? { validationRegex: fieldRegex } : {}),
                                displayOrder: 1,
                              },
                            ],
                          },
                        ],
                      }),
                    });
                    await loadBillers();
                    return created;
                  }, `Created biller ${newCode}`);
                }}
              >
                <label>
                  Code (UPPERCASE)
                  <input
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    pattern="[A-Z0-9_]{3,32}"
                    placeholder="GASCO"
                    required
                  />
                </label>
                <label>
                  Name
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="GasCo"
                    required
                  />
                </label>
                <label>
                  Protocol
                  <select
                    value={newProtocol}
                    onChange={(e) => setNewProtocol(e.target.value as BillerProtocol)}
                  >
                    {BILLER_PROTOCOLS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Adapter Key
                  <input
                    value={newAdapterKey}
                    onChange={(e) => setNewAdapterKey(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Timeout (ms)
                  <input
                    type="number"
                    min={1000}
                    max={60000}
                    value={newTimeoutMs}
                    onChange={(e) => setNewTimeoutMs(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Settlement Cycle
                  <select
                    value={newCycle}
                    onChange={(e) => setNewCycle(e.target.value as SettlementCycle)}
                  >
                    {SETTLEMENT_CYCLES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Service Code
                  <input
                    value={svcCode}
                    onChange={(e) => setSvcCode(e.target.value)}
                    placeholder="GAS_BILL"
                    required
                  />
                </label>
                <label>
                  Service Name
                  <input
                    value={svcName}
                    onChange={(e) => setSvcName(e.target.value)}
                    placeholder="Gas Bill"
                    required
                  />
                </label>
                <label>
                  Input Field Name
                  <input
                    value={fieldName}
                    onChange={(e) => setFieldName(e.target.value)}
                    placeholder="meter"
                    required
                  />
                </label>
                <label>
                  Field Data Type
                  <select
                    value={fieldType}
                    onChange={(e) => setFieldType(e.target.value as FieldDataType)}
                  >
                    {FIELD_DATA_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Validation Regex (optional)
                  <input value={fieldRegex} onChange={(e) => setFieldRegex(e.target.value)} />
                </label>
                <button type="submit" className="btn-primary" disabled={loading}>
                  Create Biller
                </button>
              </form>
            </div>

            <div className="sub-card">
              <h3>Update / Disable Biller</h3>
              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const res = await api<Biller>(
                      `/admin/billers/${encodeURIComponent(editBillerId)}`,
                      {
                        method: 'PATCH',
                        body: JSON.stringify({
                          name: editName,
                          enabled: editEnabled,
                          timeoutMs: Number(editTimeoutMs),
                        }),
                      },
                    );
                    await loadBillers();
                    return res;
                  }, 'Biller updated');
                }}
              >
                <label>
                  Biller ID (UUID)
                  <input
                    value={editBillerId}
                    onChange={(e) => setEditBillerId(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Name
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} required />
                </label>
                <label>
                  Timeout (ms)
                  <input
                    type="number"
                    min={1000}
                    max={60000}
                    value={editTimeoutMs}
                    onChange={(e) => setEditTimeoutMs(e.target.value)}
                    required
                  />
                </label>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={editEnabled}
                    onChange={(e) => setEditEnabled(e.target.checked)}
                  />
                  Enabled
                </label>
                <div className="row-wrap">
                  <button type="submit" className="btn-primary" disabled={loading}>
                    Save Update
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={loading || !editBillerId}
                    onClick={() =>
                      void run(async () => {
                        const res = await api<Biller>(
                          `/admin/billers/${encodeURIComponent(editBillerId)}/disable`,
                          { method: 'POST' },
                        );
                        await loadBillers();
                        return res;
                      }, 'Biller disabled')
                    }
                  >
                    Disable Biller
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      ) : null}

      {/* Fee Rules */}
      <section className="card">
        <div className="card-header">
          <h2>Fee Rules</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(loadFeeRules, 'Fee rules refreshed')}
          >
            Refresh
          </button>
        </div>

        {feeRules.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Biller ID</th>
                  <th>Ver</th>
                  <th>Formula</th>
                  <th>Flat</th>
                  <th>Rate BPS</th>
                  <th>Effective From</th>
                </tr>
              </thead>
              <tbody>
                {feeRules.map((r) => (
                  <tr key={r.feeRuleId}>
                    <td className="mono">{r.billerId}</td>
                    <td>v{r.version}</td>
                    <td>{r.formulaType}</td>
                    <td className="mono">{r.flatAmountEgp ?? '—'}</td>
                    <td>{r.rateBps ?? '—'}</td>
                    <td>{formatTime(r.effectiveFrom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="hint">No fee rules found.</p>
        )}

        {isAdmin ? (
          <form
            className="form-grid"
            style={{ marginTop: '0.75rem' }}
            onSubmit={(event) => {
              event.preventDefault();
              const headers = requireStepUp('FEE_RULE_CREATE');
              if (!headers) return;
              void run(async () => {
                const payload: Record<string, unknown> = {
                  billerId: feeBillerId,
                  formulaType,
                  effectiveFrom: new Date().toISOString(),
                };
                if (formulaType === 'FLAT' || formulaType === 'TIERED') {
                  payload.flatAmountEgp = flatAmountEgp;
                }
                if (formulaType === 'PERCENT_WITH_FLOOR' || formulaType === 'TIERED') {
                  payload.rateBps = Number(rateBps);
                }
                if (formulaType === 'TIERED') {
                  payload.tierThresholdEgp = tierThresholdEgp;
                }
                if (minFeeEgp) payload.minFeeEgp = minFeeEgp;
                if (maxFeeEgp) payload.maxFeeEgp = maxFeeEgp;

                const created = await api<FeeRuleView>('/admin/fee-rules', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify(payload),
                });
                setStepUp(null);
                await loadFeeRules();
                return created;
              }, 'Fee rule version created');
            }}
          >
            <label>
              Biller ID *
              <input value={feeBillerId} onChange={(e) => setFeeBillerId(e.target.value)} required />
            </label>
            <label>
              Formula Type
              <select
                value={formulaType}
                onChange={(e) => setFormulaType(e.target.value as FeeFormulaType)}
              >
                {FEE_FORMULA_TYPES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            {formulaType === 'FLAT' || formulaType === 'TIERED' ? (
              <label>
                Flat Amount (EGP)
                <input
                  value={flatAmountEgp}
                  onChange={(e) => setFlatAmountEgp(e.target.value)}
                  pattern="\d{1,12}\.\d{2}"
                  required
                />
              </label>
            ) : null}
            {formulaType === 'PERCENT_WITH_FLOOR' || formulaType === 'TIERED' ? (
              <label>
                Rate (BPS, 100 = 1%)
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={rateBps}
                  onChange={(e) => setRateBps(e.target.value)}
                  required
                />
              </label>
            ) : null}
            {formulaType === 'TIERED' ? (
              <label>
                Tier Threshold (EGP)
                <input
                  value={tierThresholdEgp}
                  onChange={(e) => setTierThresholdEgp(e.target.value)}
                  pattern="\d{1,12}\.\d{2}"
                  required
                />
              </label>
            ) : null}
            <label>
              Min Fee (optional)
              <input value={minFeeEgp} onChange={(e) => setMinFeeEgp(e.target.value)} placeholder="1.00" />
            </label>
            <label>
              Max Fee (optional)
              <input value={maxFeeEgp} onChange={(e) => setMaxFeeEgp(e.target.value)} placeholder="50.00" />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Create Fee Rule (Step-Up)
            </button>
          </form>
        ) : null}
      </section>

      {/* Promotions */}
      <section className="card">
        <div className="card-header">
          <h2>Promotions</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(loadPromotions, 'Promotions refreshed')}
          >
            Refresh
          </button>
        </div>

        {promotions.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Biller ID</th>
                  <th>Status</th>
                  <th>Override EGP</th>
                  <th>Window</th>
                  <th>Promotion ID</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {promotions.map((p) => (
                  <tr
                    key={p.promotionId}
                    className={p.promotionId === patchPromoId ? 'row-selected' : undefined}
                  >
                    <td>{p.name}</td>
                    <td className="mono">{p.billerId}</td>
                    <td>
                      <Badge value={p.status} />
                    </td>
                    <td className="mono">{p.feeOverrideEgp ?? '—'}</td>
                    <td>
                      {formatTime(p.startsAt)} → {formatTime(p.endsAt)}
                    </td>
                    <td className="mono">{p.promotionId}</td>
                    <td>
                      {isAdmin ? (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => setPatchPromoId(p.promotionId)}
                        >
                          Select
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="hint">No promotions configured.</p>
        )}

        {isAdmin ? (
          <div className="two-col" style={{ marginTop: '0.75rem' }}>
            <form
              className="form-grid"
              onSubmit={(event) => {
                event.preventDefault();
                const headers = requireStepUp('PROMOTION_CREATE');
                if (!headers) return;
                void run(async () => {
                  const created = await api<PromotionView>('/admin/promotions', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      billerId: promoBillerId,
                      name: promoName,
                      startsAt: new Date(promoStartsAt).toISOString(),
                      endsAt: new Date(promoEndsAt).toISOString(),
                      feeOverrideEgp: promoOverrideEgp,
                    }),
                  });
                  setStepUp(null);
                  setPatchPromoId(created.promotionId);
                  await loadPromotions();
                  return created;
                }, 'Promotion created');
              }}
            >
              <label>
                Biller ID *
                <input
                  value={promoBillerId}
                  onChange={(e) => setPromoBillerId(e.target.value)}
                  required
                />
              </label>
              <label>
                Name *
                <input
                  value={promoName}
                  onChange={(e) => setPromoName(e.target.value)}
                  minLength={3}
                  maxLength={120}
                  required
                />
              </label>
              <label>
                Fee Override (EGP)
                <input
                  value={promoOverrideEgp}
                  onChange={(e) => setPromoOverrideEgp(e.target.value)}
                  pattern="\d{1,12}\.\d{2}"
                  required
                />
              </label>
              <label>
                Starts At
                <input
                  type="datetime-local"
                  value={promoStartsAt}
                  onChange={(e) => setPromoStartsAt(e.target.value)}
                  required
                />
              </label>
              <label>
                Ends At
                <input
                  type="datetime-local"
                  value={promoEndsAt}
                  onChange={(e) => setPromoEndsAt(e.target.value)}
                  required
                />
              </label>
              <button type="submit" className="btn-primary" disabled={loading}>
                Create Promotion (Step-Up)
              </button>
            </form>

            <form
              className="form-grid"
              onSubmit={(event) => {
                event.preventDefault();
                const headers = requireStepUp('PROMOTION_UPDATE');
                if (!headers) return;
                void run(async () => {
                  const updated = await api<PromotionView>(
                    `/admin/promotions/${encodeURIComponent(patchPromoId)}`,
                    {
                      method: 'PATCH',
                      headers,
                      body: JSON.stringify({ status: patchPromoStatus }),
                    },
                  );
                  setStepUp(null);
                  await loadPromotions();
                  return updated;
                }, `Promotion updated to ${patchPromoStatus}`);
              }}
            >
              <label>
                Promotion ID (UUID)
                <input
                  value={patchPromoId}
                  onChange={(e) => setPatchPromoId(e.target.value)}
                  required
                />
              </label>
              <label>
                New Status
                <select
                  value={patchPromoStatus}
                  onChange={(e) => setPatchPromoStatus(e.target.value as PromotionStatus)}
                >
                  {PROMOTION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="btn-secondary" disabled={loading}>
                Update Promotion (Step-Up)
              </button>
            </form>
          </div>
        ) : null}
      </section>

      {/* Limit Rules */}
      <section className="card">
        <div className="card-header">
          <h2>Limit Rules (Fraud &amp; Risk)</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(loadLimitRules, 'Limit rules refreshed')}
          >
            Refresh
          </button>
        </div>

        {limitRules.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Ver</th>
                  <th>Min / Max</th>
                  <th>Single Cap</th>
                  <th>Daily Allowance</th>
                  <th>Effective From</th>
                </tr>
              </thead>
              <tbody>
                {limitRules.map((r) => (
                  <tr key={r.limitRuleId}>
                    <td>
                      <Badge value={r.verificationTier} />
                    </td>
                    <td>v{r.version}</td>
                    <td className="mono">
                      {r.minPaymentEgp} – {r.maxPaymentEgp}
                    </td>
                    <td className="mono">{r.singlePaymentCapEgp}</td>
                    <td className="mono">{r.dailyAllowanceEgp}</td>
                    <td>{formatTime(r.effectiveFrom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="hint">No limit rules configured.</p>
        )}

        {isAdmin ? (
          <form
            className="form-grid"
            style={{ marginTop: '0.75rem' }}
            onSubmit={(event) => {
              event.preventDefault();
              const headers = requireStepUp('LIMIT_RULE_CREATE');
              if (!headers) return;
              void run(async () => {
                const created = await api<LimitRuleView>('/admin/limit-rules', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    verificationTier: limitTier,
                    minPaymentEgp: minPayEgp,
                    maxPaymentEgp: maxPayEgp,
                    singlePaymentCapEgp: singleCapEgp,
                    dailyAllowanceEgp: dailyAllowEgp,
                    effectiveFrom: new Date().toISOString(),
                  }),
                });
                setStepUp(null);
                await loadLimitRules();
                return created;
              }, `Created ${limitTier} limit rule`);
            }}
          >
            <label>
              Tier
              <select
                value={limitTier}
                onChange={(e) => {
                  const next = e.target.value as VerificationTier;
                  setLimitTier(next);
                  setSingleCapEgp(next === 'BASIC' ? '5000.00' : '10000.00');
                  setDailyAllowEgp(next === 'BASIC' ? '5000.00' : '30000.00');
                }}
              >
                {VERIFICATION_TIERS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Min Payment (≥ 5.00)
              <input value={minPayEgp} onChange={(e) => setMinPayEgp(e.target.value)} required />
            </label>
            <label>
              Max Payment (≤ 10000.00)
              <input value={maxPayEgp} onChange={(e) => setMaxPayEgp(e.target.value)} required />
            </label>
            <label>
              Single Cap
              <input
                value={singleCapEgp}
                onChange={(e) => setSingleCapEgp(e.target.value)}
                required
              />
            </label>
            <label>
              Daily Allowance
              <input
                value={dailyAllowEgp}
                onChange={(e) => setDailyAllowEgp(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="btn-primary" disabled={loading}>
              Create Limit Rule (Step-Up)
            </button>
          </form>
        ) : null}
      </section>

      <JsonDetails data={data} />
    </div>
  );
}
