import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  decodePaymentCursor,
  encodePaymentCursor,
} from '../../apps/s3-payment-orchestration/src/payments/domain/payment-cursor';
import { PaymentSearchService } from '../../apps/s3-payment-orchestration/src/payments/payment-search-service.service';
import { PaymentSearchQueryDto } from '../../apps/s3-payment-orchestration/src/payments/dto/payments.dto';
import { PaymentClosedPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-closed-policy.service';
import {
  MemoryPaymentRepository,
  MemoryPaymentStateHistoryRepository,
  MemoryRefundRecordRepository,
  MemoryRefundRequestRepository,
  actor,
  buildS3,
  paymentRow,
  uuid,
} from '../doubles/s3-fakes';

const createdAt = new Date('2026-12-04T02:00:00.000Z');
const paymentRef = 'PL-2026-000123';
const now = new Date('2026-12-04T12:00:00.000Z');

function buildSearch() {
  const payments = new MemoryPaymentRepository();
  const service = new PaymentSearchService(
    payments,
    new MemoryPaymentStateHistoryRepository(),
    new MemoryRefundRequestRepository(),
    new MemoryRefundRecordRepository(),
    new PaymentClosedPolicy(),
  );
  return { payments, service };
}

const query = (overrides: Partial<PaymentSearchQueryDto> = {}): PaymentSearchQueryDto =>
  Object.assign(new PaymentSearchQueryDto(), overrides);
const encode = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('S3-PAY-02 - payment search cursor', () => {
  it('S3-PAY-02 - a cursor round-trips its createdAt and paymentRef position', () => {
    const cursor = encodePaymentCursor({ createdAt, paymentRef }, now);

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodePaymentCursor(cursor, now)).toEqual({ createdAt, paymentRef });
  });

  it('S3-PAY-02 - a malformed cursor is 400', () => {
    expect(() => decodePaymentCursor('not-a-cursor', now)).toThrow(BadRequestException);
    expect(() => decodePaymentCursor(encode([1, 2, 3]), now)).toThrow(BadRequestException);
  });

  it('S3-PAY-02 - a cursor older than 24 hours is 400', () => {
    const issuedAt = new Date(now.getTime() - 24 * 60 * 60 * 1000 - 1);
    const cursor = encodePaymentCursor({ createdAt, paymentRef }, issuedAt);

    expect(() => decodePaymentCursor(cursor, now)).toThrow('cursor has expired');
  });

  it('S3-PAY-02 - a cursor younger than 24 hours is accepted', () => {
    const issuedAt = new Date(now.getTime() - 23 * 60 * 60 * 1000);
    const cursor = encodePaymentCursor({ createdAt, paymentRef }, issuedAt);

    expect(decodePaymentCursor(cursor, now)).toEqual({ createdAt, paymentRef });
  });

  it('S3-PAY-02 - a cursor from the future beyond clock skew is 400', () => {
    const issuedAt = new Date(now.getTime() + 10 * 60 * 1000);
    const cursor = encodePaymentCursor({ createdAt, paymentRef }, issuedAt);

    expect(() => decodePaymentCursor(cursor, now)).toThrow(BadRequestException);
  });

  it('S3-PAY-02 - a cursor scoped to another endpoint is 400', () => {
    const cursor = encode({
      s: 'reconciliation.reports',
      t: createdAt.toISOString(),
      id: paymentRef,
      iat: now.toISOString(),
    });

    expect(() => decodePaymentCursor(cursor, now)).toThrow(BadRequestException);
  });

  it('S3-PAY-02 - a numeric timestamp is rejected, not coerced', () => {
    const cursor = encode({ s: 'payments.search', t: 123, id: paymentRef, iat: now.toISOString() });

    expect(() => decodePaymentCursor(cursor, now)).toThrow(BadRequestException);
  });

  it('S3-PAY-02 - an unparsable createdAt or issuedAt is 400', () => {
    expect(() =>
      decodePaymentCursor(
        encode({ s: 'payments.search', t: 'nope', id: paymentRef, iat: now.toISOString() }),
        now,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      decodePaymentCursor(
        encode({ s: 'payments.search', t: createdAt.toISOString(), id: paymentRef, iat: 'nope' }),
        now,
      ),
    ).toThrow(BadRequestException);
  });

  it('S3-PAY-02 - an empty paymentRef is 400', () => {
    const cursor = encode({
      s: 'payments.search',
      t: createdAt.toISOString(),
      id: '',
      iat: now.toISOString(),
    });

    expect(() => decodePaymentCursor(cursor, now)).toThrow(BadRequestException);
  });
});

describe('S3-PAY-02 - scoped payment search', () => {
  const customer = uuid(1);
  const otherCustomer = uuid(2);
  const agent = uuid(3);

  it('S3-PAY-02 - maps every query field into the repository filter', async () => {
    const { payments, service } = buildSearch();
    const from = '2026-12-01T00:00:00.000Z';
    const to = '2026-12-05T00:00:00.000Z';

    await service.search(
      query({
        paymentRef: 'PL-1',
        customerId: customer,
        agentId: agent,
        billerId: uuid(10),
        state: 'COMPLETED',
        from,
        to,
        limit: 10,
      }),
      actor({ actorId: customer }),
    );

    expect(payments.searchFilters[0]).toMatchObject({
      paymentRef: 'PL-1',
      customerId: customer,
      agentId: agent,
      billerId: uuid(10),
      state: 'COMPLETED',
      from: new Date(from),
      to: new Date(to),
      limit: 11,
      ownerActor: { actorType: 'CUSTOMER', actorId: customer },
    });
  });

  it('S3-PAY-02 - from after to is 400', async () => {
    const { service } = buildSearch();

    await expect(
      service.search(
        query({ from: '2026-12-05T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' }),
        actor({ actorId: customer }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('S3-PAY-02 - a CUSTOMER scope is ANDed and a customerId filter cannot widen it', async () => {
    const { payments, service } = buildSearch();
    await payments.create(paymentRow({ customerId: customer }));
    await payments.create(paymentRow({ customerId: otherCustomer }));

    const page = await service.search(
      query({ customerId: otherCustomer }),
      actor({ actorId: customer }),
    );

    expect(page.items).toHaveLength(0);
    expect(payments.searchFilters[0]).toMatchObject({
      customerId: otherCustomer,
      ownerActor: { actorType: 'CUSTOMER', actorId: customer },
    });
  });

  it('S3-PAY-02 - an AGENT scope is agentId and cannot be widened by a customerId filter', async () => {
    const { payments, service } = buildSearch();
    await payments.create(paymentRow({ customerId: customer, agentId: agent }));
    await payments.create(paymentRow({ customerId: otherCustomer, agentId: uuid(4) }));

    const page = await service.search(
      query({ customerId: otherCustomer }),
      actor({ actorId: agent, actorType: 'AGENT' }),
    );

    expect(page.items).toHaveLength(0);
    expect(payments.searchFilters[0]).toMatchObject({
      customerId: otherCustomer,
      ownerActor: { actorType: 'AGENT', actorId: agent },
    });
  });

  it('S3-PAY-02 - a SUPPORT search has no owner scope', async () => {
    const { payments, service } = buildSearch();
    await payments.create(paymentRow({ customerId: customer }));
    await payments.create(paymentRow({ customerId: otherCustomer }));

    const page = await service.search(
      query(),
      actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['SUPPORT'] }),
    );

    expect(page.items).toHaveLength(2);
    expect(payments.searchFilters[0].ownerActor).toBeUndefined();
  });

  it('S3-PAY-02 - a STAFF actor without SUPPORT is 403', async () => {
    const { service } = buildSearch();

    await expect(
      service.search(query(), actor({ actorId: uuid(9), actorType: 'STAFF', roles: ['ADMIN'] })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-PAY-02 - the repository is asked for limit + 1 rows', async () => {
    const { payments, service } = buildSearch();

    await service.search(query({ limit: 2 }), actor({ actorId: customer }));

    expect(payments.searchFilters[0].limit).toBe(3);
  });

  it('S3-PAY-02 - a full page returns nextCursor from the last returned row', async () => {
    const { payments, service } = buildSearch();
    const newest = await payments.create(
      paymentRow({ customerId: customer, createdAt: new Date('2026-12-04T10:00:00Z') }),
    );
    const middle = await payments.create(
      paymentRow({ customerId: customer, createdAt: new Date('2026-12-04T09:00:00Z') }),
    );
    await payments.create(
      paymentRow({ customerId: customer, createdAt: new Date('2026-12-04T08:00:00Z') }),
    );

    const page = await service.search(query({ limit: 2 }), actor({ actorId: customer }));

    expect(page.items.map((item) => item.paymentRef)).toEqual([
      newest.paymentRef,
      middle.paymentRef,
    ]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodePaymentCursor(page.nextCursor!)).toEqual({
      createdAt: middle.createdAt,
      paymentRef: middle.paymentRef,
    });
  });

  it('S3-PAY-02 - a short page returns nextCursor null', async () => {
    const { payments, service } = buildSearch();
    await payments.create(paymentRow({ customerId: customer }));

    const page = await service.search(query({ limit: 2 }), actor({ actorId: customer }));

    expect(page.nextCursor).toBeNull();
  });

  it('S3-PAY-02 - the next request decodes the cursor into the after position', async () => {
    const { payments, service } = buildSearch();
    const position = { createdAt: new Date('2026-12-04T09:00:00Z'), paymentRef: 'PL-2026-000050' };

    await service.search(
      query({ cursor: encodePaymentCursor(position) }),
      actor({ actorId: customer }),
    );

    expect(payments.searchFilters[0].after).toEqual(position);
  });

  it('S3-PAY-02 - PaymentsService delegates search to the read service', async () => {
    const built = buildS3();
    await built.payments.create(paymentRow({ customerId: customer }));

    const page = await built.service.searchPayments(query(), actor({ actorId: customer }));

    expect(page.items).toHaveLength(1);
  });
});
