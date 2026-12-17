import { CanonicalCsvSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/canonical-csv-settlement-parser.adapter';
import type { SettlementFile } from '../../apps/s7-reconciliation/src/reconciliation/domain/settlement';

const parser = new CanonicalCsvSettlementParser();

const file = (content: string): SettlementFile => ({
  fileName: 'canonical.csv',
  billerId: '11111111-1111-4111-8111-111111111111',
  billerCode: 'CANONICAL',
  businessDate: new Date('2026-12-03T00:00:00.000Z'),
  content,
});

const HEADER = 'payment_ref,amount_egp,status,biller_reference,outcome';

describe('S7 settlement parser - canonical CSV', () => {
  it('parses lines and normalizes the outcome', async () => {
    const lines = await parser.parse(
      file(`${HEADER}\nPL-1,10.00,CAPTURED,B-1,success\nPL-2,5.50,REFUSED,,FAILED\n`),
    );

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      lineNo: 2,
      paymentRef: 'PL-1',
      status: 'CAPTURED',
      outcome: 'SUCCESS',
      billerReference: 'B-1',
    });
    expect(lines[0].amountEgp.amount).toBe('10.00');
    expect(lines[1]).toMatchObject({
      paymentRef: 'PL-2',
      outcome: 'FAILED',
      billerReference: null,
    });
  });

  it('treats an empty payment_ref as null', async () => {
    const lines = await parser.parse(file(`${HEADER}\n,1.00,OK,,PENDING\n`));
    expect(lines[0].paymentRef).toBeNull();
  });

  it('returns no lines for an empty file', async () => {
    await expect(parser.parse(file(''))).resolves.toEqual([]);
  });

  it('rejects a file missing a required column', async () => {
    await expect(
      parser.parse(file('payment_ref,amount_egp,status\nPL-1,10.00,OK\n')),
    ).rejects.toThrow('outcome');
  });

  it('rejects an invalid amount instead of coercing it', async () => {
    await expect(parser.parse(file(`${HEADER}\nPL-1,10,OK,,SUCCESS\n`))).rejects.toThrow(
      'invalid amount_egp',
    );
  });

  it('rejects an unknown outcome', async () => {
    await expect(parser.parse(file(`${HEADER}\nPL-1,10.00,OK,,SETTLED\n`))).rejects.toThrow(
      'unknown outcome',
    );
  });

  it('rejects a row with the wrong number of columns', async () => {
    await expect(parser.parse(file(`${HEADER}\nPL-1,10.00,OK\n`))).rejects.toThrow('columns');
  });
});
