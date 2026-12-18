import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { SettlementFileImporter } from '../../apps/s7-reconciliation/src/reconciliation/workers/settlement-file-importer.worker';
import { SettlementParserRegistry } from '../../apps/s7-reconciliation/src/reconciliation/settlement-parser-registry.service';
import { CanonicalCsvSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/canonical-csv-settlement-parser.adapter';
import { AquaCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/aqua-co-settlement-parser.adapter';
import { ElectroCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/electro-co-settlement-parser.adapter';
import { NetCoSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/net-co-settlement-parser.adapter';
import { TopUpNetSettlementParser } from '../../apps/s7-reconciliation/src/reconciliation/adapters/top-up-net-settlement-parser.adapter';
import type { SettlementFile } from '../../apps/s7-reconciliation/src/reconciliation/domain/settlement';
import {
  FakeSettlementLineRepository,
  FakeSettlementRecordRepository,
  makeSettlement,
} from '../harness/s7-fakes';

const BILLER_ID = '11111111-1111-4111-8111-111111111111';
const BUSINESS_DATE = new Date('2026-12-03T00:00:00.000Z');
const CONTENT =
  'payment_ref,amount_egp,status,biller_reference,outcome\nPL-1,10.00,OK,B-1,SUCCESS\nPL-2,5.50,NO,,FAILED\n';

const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

const file = (overrides: Partial<SettlementFile> = {}): SettlementFile => ({
  fileName: 'canonical-2026-12-03.csv',
  billerId: BILLER_ID,
  billerCode: 'CANONICAL',
  businessDate: BUSINESS_DATE,
  content: CONTENT,
  ...overrides,
});

function build() {
  const records = new FakeSettlementRecordRepository();
  const lines = new FakeSettlementLineRepository();
  const registry = new SettlementParserRegistry(
    new CanonicalCsvSettlementParser(),
    new AquaCoSettlementParser(),
    new ElectroCoSettlementParser(),
    new NetCoSettlementParser(),
    new TopUpNetSettlementParser(),
  );
  return { records, lines, importer: new SettlementFileImporter(records, lines, registry) };
}

describe('S7 settlement importer', () => {
  it('persists the record and its lines as PROCESSED', async () => {
    const h = build();

    const result = await h.importer.importFile(file());

    expect(result.created).toBe(true);
    expect(result.record.status).toBe('PROCESSED');
    expect(result.record.checksum).toBe(sha256(CONTENT));
    expect(result.record.totalEgp.toFixed(2)).toBe('15.50');
    expect(result.lines).toHaveLength(2);
  });

  it('is idempotent for the same file', async () => {
    const h = build();
    await h.importer.importFile(file());

    const again = await h.importer.importFile(file());

    expect(again.created).toBe(false);
    expect(h.records.rows).toHaveLength(1);
    expect(again.lines).toHaveLength(2);
  });

  it('rejects a checksum that does not match the content', async () => {
    const h = build();
    await expect(h.importer.importFile(file({ checksum: 'a'.repeat(64) }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(h.records.rows).toHaveLength(0);
  });

  it('rejects a reused file name with different content', async () => {
    const h = build();
    await h.importer.importFile(file());

    await expect(
      h.importer.importFile(file({ content: `${CONTENT}PL-3,1.00,OK,,SUCCESS\n` })),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('resumes an IMPORTED record that has no lines yet', async () => {
    const h = build();
    h.records.rows.push(
      makeSettlement({
        billerId: BILLER_ID,
        businessDate: BUSINESS_DATE,
        fileName: 'canonical-2026-12-03.csv',
        checksum: sha256(CONTENT),
        status: 'IMPORTED',
      }),
    );

    const result = await h.importer.importFile(file());

    expect(result.created).toBe(false);
    expect(result.record.status).toBe('PROCESSED');
    expect(result.lines).toHaveLength(2);
  });

  it('imports a NetCo pipe file through its own parser', async () => {
    const h = build();
    const result = await h.importer.importFile(
      file({
        billerCode: 'NETCO',
        fileName: 'netco-2026-12-03.csv',
        content: 'payment_ref|amount_egp|status|batch_ref\nPL-1|10.00|SUCCESS|B-1\n',
      }),
    );

    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({ paymentRef: 'PL-1', outcome: 'SUCCESS' });
  });
});
