import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery } from '../api';
import {
  NOTIFICATION_STATUSES,
  type NotificationStatus,
  type NotificationTask,
  type PageResponse,
} from '../types';
import {
  Badge,
  CopyValue,
  FieldHint,
  JsonDetails,
  StatusAlert,
  formatTime,
  friendlyLabel,
  useApiAction,
} from './Ui';

const CHANNELS = ['SMS', 'PUSH'] as const;

export function NotificationsSection() {
  const [items, setItems] = useState<NotificationTask[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<NotificationStatus | ''>('');
  const [channelFilter, setChannelFilter] = useState<'SMS' | 'PUSH' | ''>('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [selected, setSelected] = useState<NotificationTask | null>(null);
  const { data, error, success, loading, run } = useApiAction();

  const loadList = useCallback(
    async (cursor?: string | null) => {
      const qs = buildQuery({ status: statusFilter, limit: 25, cursor });
      const page = await api<PageResponse<NotificationTask>>(`/notifications${qs}`);
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      return page;
    },
    [statusFilter],
  );

  useEffect(() => {
    void run(() => loadList());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleItems = items.filter(
    (item) =>
      (!channelFilter || item.channel === channelFilter) &&
      (!paymentFilter ||
        (item.paymentRef ?? '').toLowerCase().includes(paymentFilter.trim().toLowerCase())),
  );

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <div>
            <h2>My Notifications</h2>
            <p className="hint">
              SMS and push messages for your payments and sign-in codes. Raw status codes stay in
              each badge tooltip and in the API response below.
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void run(() => loadList(), 'Notifications refreshed')}
          >
            Refresh
          </button>
        </div>

        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            setItems([]);
            void run(() => loadList(), 'Filter applied');
          }}
        >
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as NotificationStatus | '')}
            >
              <option value="">All statuses</option>
              {NOTIFICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {friendlyLabel(s)} ({s})
                </option>
              ))}
            </select>
          </label>
          <label>
            Channel
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as 'SMS' | 'PUSH' | '')}
            >
              <option value="">All channels</option>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {friendlyLabel(c)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Payment Ref
            <input
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              placeholder="PL-2026-..."
            />
            <FieldHint>Filters the rows already loaded.</FieldHint>
          </label>
          <button type="submit" className="btn-secondary" disabled={loading}>
            Apply Status Filter
          </button>
        </form>

        {visibleItems.length === 0 ? (
          error ? (
            <p className="error-state">
              Could not load notifications.{' '}
              <button type="button" className="btn-ghost" onClick={() => void run(() => loadList())}>
                Retry
              </button>
            </p>
          ) : (
            <p className="hint">
              {items.length === 0
                ? 'No notifications yet.'
                : 'No loaded notification matches the channel or payment filter.'}
            </p>
          )
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Notification</th>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Payment Ref</th>
                  <th>Delivered</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((n) => (
                  <tr
                    key={n.notificationId}
                    className={
                      selected?.notificationId === n.notificationId ? 'row-selected' : undefined
                    }
                  >
                    <td>
                      <CopyValue value={n.notificationId} />
                    </td>
                    <td>
                      <Badge value={n.channel} />
                    </td>
                    <td>
                      <Badge value={n.status} />
                    </td>
                    <td>{n.attempts}</td>
                    <td>{n.paymentRef ? <CopyValue value={n.paymentRef} /> : '—'}</td>
                    <td>{formatTime(n.deliveredAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={loading}
                        onClick={() =>
                          void run(async () => {
                            const detail = await api<NotificationTask>(
                              `/notifications/${encodeURIComponent(n.notificationId)}`,
                            );
                            setSelected(detail);
                            return detail;
                          })
                        }
                      >
                        Detail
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
            onClick={() => void run(() => loadList(nextCursor))}
          >
            Load more notifications
          </button>
        ) : null}
      </section>

      {selected ? (
        <section className="card">
          <h3>Notification Detail</h3>
          <div className="kv-grid">
            <div>
              <span className="kv-label">Notification</span>
              <CopyValue value={selected.notificationId} />
            </div>
            <div>
              <span className="kv-label">Status</span>
              <Badge value={selected.status} />
            </div>
            <div>
              <span className="kv-label">Channel / Attempts</span>
              <span>
                {friendlyLabel(selected.channel)} ({selected.attempts} attempt
                {selected.attempts === 1 ? '' : 's'})
              </span>
            </div>
            <div>
              <span className="kv-label">Payment Ref</span>
              {selected.paymentRef ? <CopyValue value={selected.paymentRef} /> : '—'}
            </div>
            <div>
              <span className="kv-label">Next Due</span>
              <span>{formatTime(selected.nextDueAt)}</span>
            </div>
            <div>
              <span className="kv-label">Delivered At</span>
              <span>{formatTime(selected.deliveredAt)}</span>
            </div>
          </div>

          <h4 style={{ marginTop: '1rem' }}>Delivery Attempts</h4>
          {selected.deliveries && selected.deliveries.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Attempt</th>
                    <th>Provider Status</th>
                    <th>Error</th>
                    <th>Attempted</th>
                    <th>Delivered</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.deliveries.map((delivery) => (
                    <tr key={delivery.deliveryId}>
                      <td>{delivery.attemptNo}</td>
                      <td>{delivery.providerStatus ?? '—'}</td>
                      <td>{delivery.errorCode ?? '—'}</td>
                      <td>{formatTime(delivery.attemptedAt)}</td>
                      <td>{formatTime(delivery.deliveredAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">No delivery attempts yet.</p>
          )}
        </section>
      ) : null}

      <JsonDetails data={data} />
    </div>
  );
}
