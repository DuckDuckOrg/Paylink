import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { NotificationDelivery, NotificationTask, Prisma } from '@prisma/client';
import { NotificationQueryService } from '../../apps/s6-notification/src/notifications/notification-query-service.service';
import { NotificationTaskRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-task.repository';
import { NotificationDeliveryRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-delivery.repository';
import { actorFromHeaders } from '../../apps/s6-notification/src/notifications/actor-context';

type TaskRow = NotificationTask & { ownerId: string | null; createdAt: Date };

interface OwnerQuery {
  status?: string;
  cursor?: { createdAt: Date; notificationId: string };
  limit: number;
}

class FakeTasks extends NotificationTaskRepository {
  readonly rows: TaskRow[] = [];
  readonly queries: Array<{ ownerId: string; query: OwnerQuery }> = [];
  findByIdCalls = 0;

  seed(ownerId: string, overrides: Partial<TaskRow> = {}): TaskRow {
    const task = {
      notificationId: randomUUID(),
      ownerId,
      paymentRef: null,
      eventId: null,
      eventKey: 'payment.result',
      channel: 'SMS',
      dedupKey: randomUUID(),
      status: 'PENDING',
      attempts: 0,
      nextDueAt: new Date('2026-12-04T18:00:00Z'),
      deliveredAt: null,
      createdAt: new Date('2026-12-04T18:00:00Z'),
      ...overrides,
    } as TaskRow;
    this.rows.push(task);
    return task;
  }

  async findByOwner(ownerId: string, query: OwnerQuery): Promise<NotificationTask[]> {
    this.queries.push({ ownerId, query });
    let rows = this.rows.filter((row) => row.ownerId === ownerId);
    if (query.status) {
      rows = rows.filter((row) => row.status === query.status);
    }
    if (query.cursor) {
      const { createdAt, notificationId } = query.cursor;
      rows = rows.filter(
        (row) =>
          row.createdAt.getTime() < createdAt.getTime() ||
          (row.createdAt.getTime() === createdAt.getTime() && row.notificationId < notificationId),
      );
    }
    rows.sort((a, b) => {
      const byTime = b.createdAt.getTime() - a.createdAt.getTime();
      return byTime !== 0 ? byTime : b.notificationId.localeCompare(a.notificationId);
    });
    return rows.slice(0, query.limit);
  }

  async findById(id: string): Promise<NotificationTask | null> {
    this.findByIdCalls += 1;
    return this.rows.find((row) => row.notificationId === id) ?? null;
  }

  async save(): Promise<never> {
    throw new Error('not used');
  }
  async findByDedupKey(): Promise<never> {
    throw new Error('not used');
  }
  async findDue(): Promise<never> {
    throw new Error('not used');
  }
  async findMany(): Promise<never> {
    throw new Error('not used');
  }
  async create(_data: Prisma.NotificationTaskCreateInput): Promise<never> {
    throw new Error('not used');
  }
}

class FakeDeliveries extends NotificationDeliveryRepository {
  readonly rows: NotificationDelivery[] = [];

  seed(
    notificationId: string,
    overrides: Partial<NotificationDelivery> = {},
  ): NotificationDelivery {
    const delivery = {
      deliveryId: randomUUID(),
      notificationId,
      eventId: null,
      channel: 'SMS',
      attemptNo: 1,
      providerStatus: 'ACCEPTED',
      errorCode: null,
      attemptedAt: new Date('2026-12-04T18:00:00Z'),
      deliveredAt: new Date('2026-12-04T18:00:01Z'),
      ...overrides,
    } as NotificationDelivery;
    this.rows.push(delivery);
    return delivery;
  }

  async findByTask(notificationId: string): Promise<NotificationDelivery[]> {
    return this.rows
      .filter((row) => row.notificationId === notificationId)
      .sort((a, b) => a.attemptNo - b.attemptNo);
  }

  async append(): Promise<never> {
    throw new Error('not used');
  }
  async findById(): Promise<never> {
    throw new Error('not used');
  }
  async findMany(): Promise<never> {
    throw new Error('not used');
  }
  async create(): Promise<never> {
    throw new Error('not used');
  }
}

const customer = (actorId: string) => ({ actorId, actorType: 'CUSTOMER' as const });
const staff = () => ({ actorId: randomUUID(), actorType: 'STAFF' as const });

function build() {
  const tasks = new FakeTasks();
  const deliveries = new FakeDeliveries();
  const service = new NotificationQueryService(tasks, deliveries);
  return { service, tasks, deliveries };
}

const listQuery = (overrides: Record<string, unknown> = {}) =>
  ({ limit: 25, ...overrides }) as never;

describe('S6-NOTIFY-01 - listNotifications', () => {
  it('returns an empty page when the owner has no tasks', async () => {
    const h = build();
    h.tasks.seed(randomUUID());

    await expect(h.service.list(customer(randomUUID()), listQuery())).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(h.tasks.queries[0].ownerId).toBeDefined();
  });

  it('lists only the caller tasks', async () => {
    const h = build();
    const owner = randomUUID();
    const mine = [h.tasks.seed(owner), h.tasks.seed(owner)];
    const foreign = h.tasks.seed(randomUUID());

    const page = await h.service.list(customer(owner), listQuery());

    expect(page.items.map((item) => item.notificationId).sort()).toEqual(
      mine.map((task) => task.notificationId).sort(),
    );
    expect(page.items.map((item) => item.notificationId)).not.toContain(foreign.notificationId);
  });

  it('filters by status', async () => {
    const h = build();
    const owner = randomUUID();
    h.tasks.seed(owner, { status: 'SENT' });
    h.tasks.seed(owner, { status: 'PENDING' });
    h.tasks.seed(owner, { status: 'UNDELIVERED' });

    const page = await h.service.list(customer(owner), listQuery({ status: 'PENDING' }));

    expect(page.items).toHaveLength(1);
    expect(page.items[0].status).toBe('PENDING');
    expect(h.tasks.queries[0].query.status).toBe('PENDING');
  });

  it('redacts list items to the documented fields', async () => {
    const h = build();
    const owner = randomUUID();
    h.tasks.seed(owner, {
      paymentRef: 'PL-2026-000123',
      eventKey: 'payment.result',
      dedupKey: 'event-1:SMS',
    });

    const page = await h.service.list(customer(owner), listQuery());
    const item = page.items[0];

    expect(Object.keys(item).sort()).toEqual([
      'attempts',
      'channel',
      'deliveredAt',
      'nextDueAt',
      'notificationId',
      'paymentRef',
      'status',
    ]);
    expect(item).not.toHaveProperty('deliveries');
    expect(item).not.toHaveProperty('ownerId');
    expect(item).not.toHaveProperty('dedupKey');
    expect(item).not.toHaveProperty('eventKey');
    expect(item).not.toHaveProperty('eventId');
    expect(item).not.toHaveProperty('createdAt');
  });

  it('paginates with limit+1 and returns no cursor on the last page', async () => {
    const h = build();
    const owner = randomUUID();
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T18:00:00Z') });
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T18:01:00Z') });
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T18:02:00Z') });

    const first = await h.service.list(customer(owner), listQuery({ limit: 2 }));
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(h.tasks.queries[0].query.limit).toBe(3);

    const second = await h.service.list(
      customer(owner),
      listQuery({ limit: 2, cursor: first.nextCursor }),
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();

    const ids = [...first.items, ...second.items].map((item) => item.notificationId);
    expect(new Set(ids).size).toBe(3);
  });

  it('orders equal createdAt by notificationId descending', async () => {
    const h = build();
    const owner = randomUUID();
    const at = new Date('2026-12-04T18:00:00Z');
    const low = h.tasks.seed(owner, {
      createdAt: at,
      notificationId: '00000000-0000-4000-8000-000000000001',
    });
    const high = h.tasks.seed(owner, {
      createdAt: at,
      notificationId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    });

    const first = await h.service.list(customer(owner), listQuery({ limit: 1 }));
    expect(first.items[0].notificationId).toBe(high.notificationId);

    const second = await h.service.list(
      customer(owner),
      listQuery({ limit: 1, cursor: first.nextCursor }),
    );
    expect(second.items[0].notificationId).toBe(low.notificationId);
  });

  it('a cursor from another owner never returns that owner rows', async () => {
    const h = build();
    const owner = randomUUID();
    const other = randomUUID();
    const older = h.tasks.seed(owner, { createdAt: new Date('2026-12-04T17:00:00Z') });
    h.tasks.seed(other, { createdAt: new Date('2026-12-04T19:00:00Z') });
    h.tasks.seed(other, { createdAt: new Date('2026-12-04T20:00:00Z') });

    const otherPage = await h.service.list(customer(other), listQuery({ limit: 1 }));
    expect(otherPage.nextCursor).toEqual(expect.any(String));

    const page = await h.service.list(customer(owner), listQuery({ cursor: otherPage.nextCursor }));

    expect(page.items).toHaveLength(1);
    expect(page.items[0].notificationId).toBe(older.notificationId);
  });

  it('rejects a tampered cursor', async () => {
    const h = build();
    const owner = randomUUID();
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T18:00:00Z') });
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T19:00:00Z') });
    const first = await h.service.list(customer(owner), listQuery({ limit: 1 }));
    const payload = JSON.parse(
      Buffer.from(first.nextCursor as string, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    const tampered = Buffer.from(JSON.stringify({ ...payload, id: 'not-a-uuid' }), 'utf8').toString(
      'base64url',
    );

    await expect(
      h.service.list(customer(owner), listQuery({ cursor: tampered })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a truncated cursor', async () => {
    const h = build();
    const owner = randomUUID();
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T18:00:00Z') });
    h.tasks.seed(owner, { createdAt: new Date('2026-12-04T19:00:00Z') });
    const first = await h.service.list(customer(owner), listQuery({ limit: 1 }));

    await expect(
      h.service.list(
        customer(owner),
        listQuery({ cursor: (first.nextCursor as string).slice(0, 6) }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a cursor from another endpoint', async () => {
    const h = build();
    const owner = randomUUID();
    const foreign = Buffer.from(
      JSON.stringify({
        s: 'payments.list',
        t: '2026-01-01T00:00:00.000Z',
        id: randomUUID(),
      }),
      'utf8',
    ).toString('base64url');

    await expect(
      h.service.list(customer(owner), listQuery({ cursor: foreign })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a staff actor is forbidden', async () => {
    const h = build();

    await expect(h.service.list(staff(), listQuery())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('actorFromHeaders rejects a missing header', () => {
    expect(() => actorFromHeaders({})).toThrow(UnauthorizedException);
  });

  it('actorFromHeaders rejects a non-UUID actor id', () => {
    expect(() => actorFromHeaders({ 'x-actor-id': 'c-1', 'x-actor-type': 'CUSTOMER' })).toThrow(
      UnauthorizedException,
    );
  });
});

describe('S6-NOTIFY-02 - getNotification', () => {
  it('returns the owned task with allowlisted deliveries', async () => {
    const h = build();
    const owner = randomUUID();
    const task = h.tasks.seed(owner);
    h.deliveries.seed(task.notificationId, { attemptNo: 2 });
    h.deliveries.seed(task.notificationId, { attemptNo: 1 });

    const view = await h.service.get(task.notificationId, customer(owner));

    expect(Object.keys(view).sort()).toEqual([
      'attempts',
      'channel',
      'deliveredAt',
      'deliveries',
      'nextDueAt',
      'notificationId',
      'paymentRef',
      'status',
    ]);
    expect(view.deliveries.map((delivery) => delivery.attemptNo)).toEqual([1, 2]);
    expect(Object.keys(view.deliveries[0]).sort()).toEqual([
      'attemptNo',
      'attemptedAt',
      'deliveredAt',
      'deliveryId',
      'errorCode',
      'providerStatus',
    ]);
  });

  it('returns an empty deliveries array when no attempt exists', async () => {
    const h = build();
    const owner = randomUUID();
    const task = h.tasks.seed(owner);

    await expect(h.service.get(task.notificationId, customer(owner))).resolves.toMatchObject({
      deliveries: [],
    });
  });

  it('hides another owner task as 404', async () => {
    const h = build();
    const task = h.tasks.seed(randomUUID());

    await expect(h.service.get(task.notificationId, customer(randomUUID()))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('treats a malformed UUID as 404', async () => {
    const h = build();

    await expect(h.service.get('n-1', customer(randomUUID()))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(h.tasks.findByIdCalls).toBe(0);
  });

  it('a staff actor is forbidden', async () => {
    const h = build();

    await expect(h.service.get(randomUUID(), staff())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never exposes OTP or internal fields', async () => {
    const h = build();
    const owner = randomUUID();
    const task = h.tasks.seed(owner, {
      dedupKey: `otp:${randomUUID()}:SMS`,
      eventKey: 'auth.otp.requested',
      paymentRef: null,
    });
    h.deliveries.seed(task.notificationId, { errorCode: 'PROVIDER_ERROR' });

    const view = await h.service.get(task.notificationId, customer(owner));
    const serialized = JSON.stringify(view);

    expect(serialized).not.toContain(task.dedupKey);
    expect(serialized).not.toContain(task.eventKey);
    expect(serialized).not.toContain(owner);
    expect(serialized).not.toContain('123456');
    expect(serialized).not.toContain('"eventId"');
  });
});
