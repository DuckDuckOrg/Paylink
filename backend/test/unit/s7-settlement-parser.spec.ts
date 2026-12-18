import { CanonicalCsvSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/canonical-csv-settlement-parser.adapter';
import { ElectroCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/electro-co-settlement-parser.adapter';
import { AquaCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/aqua-co-settlement-parser.adapter';
import { TopUpNetSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/top-up-net-settlement-parser.adapter';
import { NetCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/net-co-settlement-parser.adapter';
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

describe('S7 settlement parsers - biller formats', () => {
  const billerFile = (billerCode: string, content: string): SettlementFile => ({
    ...file(content),
    billerCode,
  });

  it('parses ElectroCo CSV rows', async () => {
    const lines = await new ElectroCoSettlementParser().parse(
      billerFile(
        'ELECTROCO',
        'payment_ref,amount_egp,result,meter_no,electro_txn\nPL-E1,350.00,PAID,M-1,ELC-1\nPL-E2,10.00,REJECTED,M-2,\n',
      ),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      paymentRef: 'PL-E1',
      status: 'PAID',
      outcome: 'SUCCESS',
      billerReference: 'ELC-1',
    });
    expect(lines[1]).toMatchObject({ outcome: 'FAILED', billerReference: null });
  });

  it('parses AquaCo XML payment elements', async () => {
    const lines = await new AquaCoSettlementParser().parse(
      billerFile(
        'AQUACO',
        '<settlement><payment ref="PL-A1" amount_egp="12.50" status="REJECTED" account="A-1"/></settlement>',
      ),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      paymentRef: 'PL-A1',
      outcome: 'FAILED',
      billerReference: 'A-1',
    });
    expect(lines[0].amountEgp.amount).toBe('12.50');
  });

  it('parses TopUpNet JSON lines', async () => {
    const lines = await new TopUpNetSettlementParser().parse(
      billerFile(
        'TOPUPNET',
        '{"paymentRef":"PL-T1","amountEgp":"20.00","status":"COMPLETED","msisdn":"0100"}\n',
      ),
    );
    expect(lines[0]).toMatchObject({
      paymentRef: 'PL-T1',
      outcome: 'SUCCESS',
      billerReference: '0100',
    });
  });

  it('parses NetCo pipe rows', async () => {
    const lines = await new NetCoSettlementParser().parse(
      billerFile('NETCO', 'payment_ref|amount_egp|status|batch_ref\nPL-N1|9.99|FAILED|B-1\n'),
    );
    expect(lines[0]).toMatchObject({
      paymentRef: 'PL-N1',
      outcome: 'FAILED',
      billerReference: 'B-1',
    });
  });

  it('rejects a malformed amount in a biller file', async () => {
    await expect(
      new NetCoSettlementParser().parse(
        billerFile('NETCO', 'payment_ref|amount_egp|status\nPL-N1|nope|FAILED\n'),
      ),
    ).rejects.toThrow('invalid amount');
  });
});
