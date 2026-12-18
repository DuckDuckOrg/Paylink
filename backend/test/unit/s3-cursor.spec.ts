import { BadRequestException } from '@nestjs/common';
import {
  decodeCursor,
  encodeCursor,
} from '../../apps/s3-payment-orchestration/src/common/keyset-cursor';

const now = new Date('2026-12-04T12:00:00.000Z');
const at = new Date('2026-12-04T02:00:00.000Z');
const id = '00000000-0000-4000-8000-000000000001';
const encode = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('S3 - endpoint-scoped keyset cursor', () => {
  it('S3 - a cursor round-trips a position for its own scope', () => {
    const cursor = encodeCursor('fee-rules.list', { at, id, rank: 3 }, now);

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor('fee-rules.list', cursor, now)).toEqual({ at, id, rank: 3 });
  });

  it('S3 - a cursor from another scope is 400', () => {
    const cursor = encodeCursor('promotions.list', { at, id }, now);

    expect(() => decodeCursor('fee-rules.list', cursor, now)).toThrow(BadRequestException);
  });

  it('S3 - a cursor older than 24 hours is 400', () => {
    const issuedAt = new Date(now.getTime() - 24 * 60 * 60 * 1000 - 1);
    const cursor = encodeCursor('promotions.list', { at, id }, issuedAt);

    expect(() => decodeCursor('promotions.list', cursor, now)).toThrow('cursor has expired');
  });

  it('S3 - a future issuedAt beyond 5 minutes is 400', () => {
    const issuedAt = new Date(now.getTime() + 10 * 60 * 1000);
    const cursor = encodeCursor('promotions.list', { at, id }, issuedAt);

    expect(() => decodeCursor('promotions.list', cursor, now)).toThrow(BadRequestException);
  });

  it('S3 - a numeric timestamp is rejected, not coerced', () => {
    const cursor = encode({ s: 'promotions.list', t: 123, id, iat: now.toISOString() });

    expect(() => decodeCursor('promotions.list', cursor, now)).toThrow(BadRequestException);
  });

  it('S3 - a malformed base64 or JSON cursor is 400', () => {
    expect(() => decodeCursor('promotions.list', 'not-a-cursor', now)).toThrow(BadRequestException);
    expect(() => decodeCursor('promotions.list', encode([1, 2, 3]), now)).toThrow(
      BadRequestException,
    );
  });

  it('S3 - a non-integer rank is 400', () => {
    const cursor = encode({
      s: 'fee-rules.list',
      t: at.toISOString(),
      id,
      r: 1.5,
      iat: now.toISOString(),
    });

    expect(() => decodeCursor('fee-rules.list', cursor, now)).toThrow(BadRequestException);
  });
});
