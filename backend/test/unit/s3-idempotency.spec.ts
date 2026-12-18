import { Money } from '@paylink/platform';
import { IdempotencyStore } from '../../apps/s3-payment-orchestration/src/payments/idempotency-store.service';
import { MemoryIdempotencyRecordRepository, uuid } from '../doubles/s3-fakes';

const input = () => ({
  actorType: 'CUSTOMER' as const,
  actorId: uuid(1),
  endpoint: 'POST /payments',
  key: 'key-12345678',
  hash: 'a'.repeat(64),
  now: new Date('2026-12-17T12:00:00Z'),
  retentionUntil: new Date('2033-12-17T12:00:00Z'),
});

describe('S3-PAY-03 - durable idempotency', () => {
  it('S3-PAY-03 - claims the scoped key before the first effect', async () => {
    const rows = new MemoryIdempotencyRecordRepository();
    const store = new IdempotencyStore(rows);

    const decision = await store.claim(input());

    expect(decision.kind).toBe('PROCEED');
    expect(rows.rows.size).toBe(1);
    expect([...rows.rows.values()][0]).toMatchObject({
      endpoint: 'POST /payments',
      idempotencyKey: 'key-12345678',
      status: 'IN_FLIGHT',
    });
  });

  it('S3-PAY-03 - a completed key with the same hash replays the stored response', async () => {
    const rows = new MemoryIdempotencyRecordRepository();
    const store = new IdempotencyStore(rows);
    const first = await store.claim(input());
    if (first.kind !== 'PROCEED') throw new Error('expected a claim');

    await store.complete(first.record, { status: 201, body: { paymentRef: 'PL-1' } });
    const second = await store.claim(input());

    expect(second.kind).toBe('REPLAY');
    expect(second.record.responseStatus).toBe(201);
    expect(second.record.responseSnapshot).toMatchObject({ paymentRef: 'PL-1' });
    expect(rows.rows.size).toBe(1);
  });

  it('S3-PAY-03 - the same key with a different hash is 409 and stores no conflict row', async () => {
    const rows = new MemoryIdempotencyRecordRepository();
    const store = new IdempotencyStore(rows);
    await store.claim(input());

    await expect(store.claim({ ...input(), hash: 'b'.repeat(64) })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
    });
    expect(rows.rows.size).toBe(1);
    expect([...rows.rows.values()][0].payloadHash).toBe('a'.repeat(64));
  });

  it('S3-PAY-03 - a later completion never overwrites the first stored response', async () => {
    const rows = new MemoryIdempotencyRecordRepository();
    const store = new IdempotencyStore(rows);
    const first = await store.claim(input());
    if (first.kind !== 'PROCEED') throw new Error('expected a claim');

    await store.complete(first.record, { status: 201, body: { paymentRef: 'PL-1' } });
    await store.complete(first.record, { status: 409, body: { code: 'STATE_CONFLICT' } });

    const replay = await store.claim(input());
    expect(replay.kind).toBe('REPLAY');
    expect(replay.record.responseStatus).toBe(201);
    expect(replay.record.responseSnapshot).toMatchObject({ paymentRef: 'PL-1' });
  });

  it('S3-PAY-03 - an in-flight key with the same hash returns the same claim, not a second row', async () => {
    const rows = new MemoryIdempotencyRecordRepository();
    const store = new IdempotencyStore(rows);
    const first = await store.claim(input());
    const second = await store.claim(input());

    expect(first.kind).toBe('PROCEED');
    expect(second.kind).toBe('PROCEED');
    expect(second.record.idempotencyId).toBe(first.record.idempotencyId);
    expect(rows.rows.size).toBe(1);
    expect(Money.from('1.00').amount).toBe('1.00');
  });
});
