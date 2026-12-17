import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { decodeCursor, encodeCursor } from '../../apps/s7-reconciliation/src/common/keyset-cursor';

const at = new Date('2026-12-04T02:00:00.000Z');
const id = '11111111-1111-4111-8111-111111111111';
const now = new Date('2026-12-04T12:00:00.000Z');
const encode = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('S7 keyset cursor', () => {
  it('round-trips a scoped cursor as base64url', () => {
    const cursor = encodeCursor('reconciliation.reports', { at, id }, now);

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor('reconciliation.reports', cursor, now)).toEqual({ at, id });
  });

  it('rejects a cursor scoped to another endpoint', () => {
    const cursor = encodeCursor('reconciliation.reports', { at, id }, now);

    expect(() => decodeCursor('reconciliation.discrepancies', cursor, now)).toThrow(
      BadRequestException,
    );
  });

  it('rejects malformed base64 and JSON', () => {
    expect(() => decodeCursor('reconciliation.reports', 'not-a-cursor', now)).toThrow(
      BadRequestException,
    );
    expect(() => decodeCursor('reconciliation.reports', encode([1, 2, 3]), now)).toThrow(
      BadRequestException,
    );
  });

  it('rejects a numeric timestamp instead of coercing it', () => {
    const cursor = encode({ s: 'reconciliation.reports', t: 123, id, iat: now.toISOString() });

    expect(() => decodeCursor('reconciliation.reports', cursor, now)).toThrow(BadRequestException);
  });

  it('rejects a non-UUID id', () => {
    const cursor = encode({
      s: 'reconciliation.reports',
      t: at.toISOString(),
      id: 'run-1',
      iat: now.toISOString(),
    });

    expect(() => decodeCursor('reconciliation.reports', cursor, now)).toThrow(BadRequestException);
  });

  it('rejects an unparsable issued-at', () => {
    const cursor = encode({ s: 'reconciliation.reports', t: at.toISOString(), id, iat: 'nope' });

    expect(() => decodeCursor('reconciliation.reports', cursor, now)).toThrow(BadRequestException);
  });

  it('rejects a future issued-at beyond clock skew', () => {
    const cursor = encodeCursor(
      'reconciliation.reports',
      { at, id },
      new Date(now.getTime() + 10 * 60 * 1000),
    );

    expect(() => decodeCursor('reconciliation.reports', cursor, now)).toThrow(BadRequestException);
  });

  it('expires after 24 hours', () => {
    const issuedAt = new Date(now.getTime() - 24 * 60 * 60 * 1000 - 1);
    const cursor = encodeCursor('reconciliation.reports', { at, id }, issuedAt);

    expect(() => decodeCursor('reconciliation.reports', cursor, now)).toThrow('cursor has expired');
  });

  it('accepts a cursor younger than 24 hours', () => {
    const issuedAt = new Date(now.getTime() - 23 * 60 * 60 * 1000);
    const cursor = encodeCursor('reconciliation.reports', { at, id }, issuedAt);

    expect(decodeCursor('reconciliation.reports', cursor, now)).toEqual({ at, id });
  });

  it('keeps random ids intact', () => {
    const random = randomUUID();
    const cursor = encodeCursor('reconciliation.discrepancies', { at, id: random }, now);

    expect(decodeCursor('reconciliation.discrepancies', cursor, now).id).toBe(random);
  });
});
