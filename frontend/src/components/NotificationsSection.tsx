import { useCallback, useEffect, useState } from 'react';
import { api, buildQuery } from '../api';
import {
  NOTIFICATION_STATUSES,
  type NotificationStatus,
  type NotificationTask,
  type PageResponse,
} from '../types';
import { Badge, JsonDetails, StatusAlert, formatTime, useApiAction } from './Ui';

export function NotificationsSection() {
  const [items, setItems] = useState<NotificationTask[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<NotificationStatus | ''>('');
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

  return (
    <div className="stack">
      <StatusAlert error={error} success={success} />
      <section className="card">
        <div className="card-header">
          <h2>My Notifications</h2>
          <form
            className="form-row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => loadList(), 'Notifications refreshed');
            }}
          >
            <label>
              Status
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as NotificationStatus | '')}
              >
                <option value="">All</option>
                {NOTIFICATION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn-secondary" disabled={loading}>
              Filter
            </button>
          </form>
        </div>

        {items.length === 0 ? (
          <p className="hint">No notifications yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Notification ID</th>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Payment Ref</th>
                  <th>Delivered</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((n) => (
                  <tr
                    key={n.notificationId}
                    className={
                      selected?.notificationId === n.notificationId ? 'row-selected' : undefined
                    }
                  >
                    <td className="mono">{n.notificationId}</td>
                    <td>{n.channel}</td>
                    <td>
                      <Badge value={n.status} />
                    </td>
                    <td>{n.attempts}</td>
                    <td className="mono">{n.paymentRef ?? '—'}</td>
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
              <span className="kv-label">ID</span>
              <code className="mono">{selected.notificationId}</code>
            </div>
            <div>
              <span className="kv-label">Status</span>
              <Badge value={selected.status} />
            </div>
            <div>
              <span className="kv-label">Channel / Attempts</span>
              <span>
                {selected.channel} ({selected.attempts} attempt{selected.attempts === 1 ? '' : 's'})
              </span>
            </div>
            <div>
              <span className="kv-label">Payment Ref</span>
              <code className="mono">{selected.paymentRef ?? '—'}</code>
            </div>
            <div>
              <span className="kv-label">Delivered At</span>
              <span>{formatTime(selected.deliveredAt)}</span>
            </div>
            <div>
              <span className="kv-label">Last Error</span>
              <span>{selected.lastError ?? '—'}</span>
            </div>
          </div>
        </section>
      ) : null}

      <JsonDetails data={data} />
    </div>
  );
}
