import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery, idempotencyKey } from '../api';
import type {
  Biller,
  BillerService,
  CustomerSummary,
  PageResponse,
  PaymentView,
  Principal,
  QuoteView,
  ServiceField,
} from '../types';
import {
  Badge,
  EntityPicker,
  FieldHint,
  JsonDetails,
  MoneyInput,
  StatusAlert,
  formatTime,
  useApiAction,
  type PickerOption,
} from './Ui';

export function PaySection({
  principal,
  onPaymentCreated,
}: {
  principal: Principal;
  onPaymentCreated: (paymentRef: string) => void;
}) {
  const isAgent = principal.actorType === 'AGENT';
  const [billers, setBillers] = useState<Biller[]>([]);
  const [selectedBillerId, setSelectedBillerId] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [fields, setFields] = useState<ServiceField[]>([]);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [batchAmountEgp, setBatchAmountEgp] = useState('150.00');
  const [quote, setQuote] = useState<QuoteView | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [customerOptions, setCustomerOptions] = useState<PickerOption[]>([]);
  const [payment, setPayment] = useState<PaymentView | null>(null);

  const { data, error, success, loading, run } = useApiAction();

  const searchCustomers = useCallback(async (q: string) => {
    const qs = buildQuery({ q, limit: 20 });
    const page = await api<PageResponse<CustomerSummary>>(`/customers${qs}`);
    setCustomerOptions(
      page.items.map((customer) => ({
        value: customer.customerId,
        label: `${customer.fullName} (${customer.phoneMasked})`,
      })),
    );
  }, []);

  const selectedBiller = billers.find((b) => b.billerId === selectedBillerId) ?? null;
  const selectedService: BillerService | null =
    selectedBiller?.services.find((s) => s.serviceId === selectedServiceId) ?? null;

  const loadFields = useCallback(async (billerId: string, serviceId: string) => {
    const res = await api<{ items: ServiceField[] }>(
      `/billers/${encodeURIComponent(billerId)}/services/${encodeURIComponent(serviceId)}/fields`,
    );
    setFields(res.items);
    setFieldValues((prev) => {
      const next: Record<string, string> = {};
      for (const f of res.items) {
        next[f.fieldName] = prev[f.fieldName] ?? '';
      }
      return next;
    });
    setQuote(null);
    return res.items;
  }, []);

  const loadBillers = useCallback(async () => {
    const res = await api<PageResponse<Biller>>('/billers');
    setBillers(res.items);
    if (res.items.length > 0 && !res.items.some((b) => b.billerId === selectedBillerId)) {
      const first = res.items[0]!;
      setSelectedBillerId(first.billerId);
      const firstSvc = first.services[0];
      if (firstSvc) {
        setSelectedServiceId(firstSvc.serviceId);
        await loadFields(first.billerId, firstSvc.serviceId);
      }
    }
    return res;
  }, [loadFields, selectedBillerId]);

  useEffect(() => {
    void run(loadBillers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectBiller = (biller: Biller) => {
    setSelectedBillerId(biller.billerId);
    const svc = biller.services.find((s) => s.enabled) ?? biller.services[0];
    setQuote(null);
    setPayment(null);
    if (svc) {
      setSelectedServiceId(svc.serviceId);
      void run(() => loadFields(biller.billerId, svc.serviceId));
    } else {
      setSelectedServiceId('');
      setFields([]);
    }
  };

  const handleSelectService = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    setQuote(null);
    setPayment(null);
    if (selectedBillerId && serviceId) {
      void run(() => loadFields(selectedBillerId, serviceId));
    }
  };

  const buildPayloadFields = () =>
    fields
      .filter((f) => f.required || (fieldValues[f.fieldName] ?? '').trim() !== '')
      .map((f) => ({ fieldName: f.fieldName, value: fieldValues[f.fieldName] ?? '' }));

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Biller Catalog</h2>
            <p className="hint">Select a biller and service to load its required inquiry fields.</p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(loadBillers, 'Biller catalog refreshed')}
          >
            Refresh Billers
          </button>
        </div>

        {billers.length === 0 ? (
          <p className="hint">No active billers found. Ask an Admin to configure billers.</p>
        ) : (
          <div className="biller-grid">
            {billers.map((biller) => {
              const active = biller.billerId === selectedBillerId;
              return (
                <button
                  key={biller.billerId}
                  type="button"
                  className={`biller-card ${active ? 'biller-card-active' : ''}`}
                  onClick={() => handleSelectBiller(biller)}
                >
                  <div className="biller-card-top">
                    <strong>{biller.name}</strong>
                    <Badge value={biller.protocol} />
                  </div>
                  <span className="mono small">
                    {biller.code} · {biller.settlementCycle}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selectedBiller ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>
                Inquire &amp; Quote — {selectedBiller.name} ({selectedBiller.code})
              </h2>
              <p className="hint">
                {selectedBiller.settlementCycle === 'BATCH'
                  ? 'Batch biller: provide the bill amount for a local quote.'
                  : 'Real-time biller: inquiry fetches the live bill amount and locks a 5-minute quote.'}
              </p>
            </div>
            {selectedService ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={loading}
                onClick={() =>
                  void run(
                    () => loadFields(selectedBiller.billerId, selectedService.serviceId),
                    'Service fields reloaded',
                  )
                }
              >
                Reload Fields
              </button>
            ) : null}
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              if (!selectedService) return;
              const payloadFields = buildPayloadFields();
              void run(async () => {
                const res = await api<QuoteView>(
                  `/billers/${encodeURIComponent(selectedBiller.billerId)}/services/${encodeURIComponent(selectedService.serviceId)}/inquiries`,
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      fields: payloadFields,
                      ...(selectedBiller.settlementCycle === 'BATCH'
                        ? { amountEgp: batchAmountEgp }
                        : {}),
                    }),
                  },
                );
                setQuote(res);
                setPayment(null);
                return res;
              }, 'Quote locked for 5 minutes');
            }}
          >
            <label>
              Service
              <select
                value={selectedServiceId}
                onChange={(e) => handleSelectService(e.target.value)}
                required
              >
                {selectedBiller.services.map((svc) => (
                  <option key={svc.serviceId} value={svc.serviceId}>
                    {svc.name} ({svc.code})
                  </option>
                ))}
              </select>
            </label>

            {fields.map((field) => (
              <label key={field.fieldId}>
                {field.fieldName}
                {field.required ? ' *' : ''}
                {field.validationRegex ? (
                  <span className="field-hint"> ({field.validationRegex})</span>
                ) : null}
                <input
                  value={fieldValues[field.fieldName] ?? ''}
                  onChange={(e) =>
                    setFieldValues((prev) => ({ ...prev, [field.fieldName]: e.target.value }))
                  }
                  required={field.required}
                  placeholder={field.dataType}
                />
              </label>
            ))}

            {selectedBiller.settlementCycle === 'BATCH' ? (
              <label>
                Amount (EGP) *
                <MoneyInput value={batchAmountEgp} onChange={setBatchAmountEgp} required />
              </label>
            ) : null}

            <button type="submit" className="btn-primary" disabled={loading || !selectedService}>
              Inquire &amp; Quote
            </button>
          </form>
        </section>
      ) : null}

      {quote ? (
        <section className="card">
          <h2>Confirm Payment</h2>
          <div className="stats-grid">
            <div className="stat-box">
              <span className="stat-label">Bill Amount</span>
              <strong className="stat-value">{quote.amountEgp} EGP</strong>
            </div>
            <div className="stat-box">
              <span className="stat-label">Fee (Rule v{quote.feeRuleVersion})</span>
              <strong className="stat-value">{quote.feeEgp} EGP</strong>
            </div>
            <div className="stat-box">
              <span className="stat-label">Total Payable</span>
              <strong className="stat-value">{quote.totalEgp} EGP</strong>
            </div>
            <div className="stat-box">
              <span className="stat-label">Expires</span>
              <strong>{formatTime(quote.expiresAt)}</strong>
            </div>
          </div>

          <form
            className="form-row"
            style={{ marginTop: '1rem' }}
            onSubmit={(event) => {
              event.preventDefault();
              const billerFields = buildPayloadFields();
              void run(async () => {
                const res = await api<PaymentView>('/payments', {
                  method: 'POST',
                  headers: { 'idempotency-key': idempotencyKey() },
                  body: JSON.stringify({
                    quoteId: quote.quoteId,
                    billerFields,
                    ...(isAgent ? { customerId } : {}),
                  }),
                });
                setPayment(res);
                return res;
              }, 'Payment submitted');
            }}
          >
            {isAgent ? (
              <label>
                Customer *
                <EntityPicker
                  value={customerId}
                  onChange={setCustomerId}
                  options={customerOptions}
                  onSearch={searchCustomers}
                  placeholder="Search name or phone, or paste a UUID"
                  required
                />
                <FieldHint>
                  Search needs 3+ characters. The customer ID is sent with the payment.
                </FieldHint>
              </label>
            ) : null}
            <button type="submit" className="btn-primary" disabled={loading}>
              Pay {quote.totalEgp} EGP
            </button>
          </form>
        </section>
      ) : null}

      {payment ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Payment Result: {payment.paymentRef}</h2>
              {payment.nextAction ? <p className="hint">{payment.nextAction}</p> : null}
            </div>
            <Badge value={payment.state} />
          </div>
          <div className="kv-grid">
            <div>
              <span className="kv-label">Amount / Fee / Total</span>
              <span className="mono">
                {payment.amountEgp} + {payment.feeEgp} = {payment.totalEgp} EGP
              </span>
            </div>
            <div>
              <span className="kv-label">Refund Deadline</span>
              <span>{formatTime(payment.refundDeadline)}</span>
            </div>
          </div>
          <div style={{ marginTop: '0.75rem' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onPaymentCreated(payment.paymentRef)}
            >
              Inspect in Payments
            </button>
          </div>
        </section>
      ) : null}

      <JsonDetails data={data} />
    </div>
  );
}
