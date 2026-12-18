import { jest } from '@jest/globals';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BillerCatalogCache } from '../../apps/s5-biller-integration/src/biller-catalog/biller-catalog-cache.service';
import { NetCoCsvCodec } from '../../apps/s5-biller-integration/src/biller-integration/net-co-csv-codec.service';
import { BatchSchedulerWorker } from '../../apps/s5-biller-integration/src/biller-integration/workers/batch-scheduler-worker.worker';

describe('S5 NetCo batch codec and scheduler', () => {
  const codec = new NetCoCsvCodec();

  it('round-trips batch rows', () => {
    const content = codec.encode([
      { paymentRef: 'PL-1', status: 'SUBMITTED', resultCode: null },
      { paymentRef: 'PL-2', status: 'FAILURE', resultCode: 'R-2' },
    ]);
    expect(codec.decode(content)).toEqual([
      { paymentRef: 'PL-1', status: 'SUBMITTED', resultCode: null },
      { paymentRef: 'PL-2', status: 'FAILURE', resultCode: 'R-2' },
    ]);
  });

  it('submits open batches and imports results from the drop folders', async () => {
    const dropDir = mkdtempSync(join(tmpdir(), 'netco-out-'));
    const resultDir = mkdtempSync(join(tmpdir(), 'netco-in-'));
    const file = {
      batchId: 'b1',
      billerId: 'biller-1',
      fileName: 'netco-2026-12-18.csv',
      businessDate: new Date('2026-12-18T00:00:00Z'),
      checksum: 'x'.repeat(64),
      submittedAt: null,
      resultReceivedAt: null,
      status: 'OPEN',
    };
    const items = [
      {
        batchItemId: 'i1',
        batchId: 'b1',
        paymentRef: 'PL-1',
        rowStatus: 'SUBMITTED',
        resultCode: null,
        resultReceivedAt: null,
      },
    ];
    const files = {
      findMany: jest.fn(async (args?: { where?: { status?: string } }) =>
        !args?.where?.status || file.status === args.where.status ? [file] : [],
      ),
      save: jest.fn(async (saved: typeof file) => Object.assign(file, saved)),
    };
    const itemRepo = {
      findByFile: jest.fn(async () => items),
      findByPayment: jest.fn(
        async (ref: string) => items.find((item) => item.paymentRef === ref) ?? null,
      ),
      save: jest.fn(async (saved: (typeof items)[number]) => Object.assign(items[0], saved)),
    };
    const worker = new BatchSchedulerWorker(files as never, itemRepo as never, codec, {
      get: (key: string) =>
        key === 'NETCO_DROP_DIR' ? dropDir : key === 'NETCO_RESULT_DIR' ? resultDir : undefined,
    } as never);

    await expect(worker.runOnce()).resolves.toEqual({ submitted: 1, processed: 0 });
    expect(file.status).toBe('SUBMITTED');
    expect(codec.decode(readFileSync(join(dropDir, file.fileName), 'utf8'))).toEqual([
      { paymentRef: 'PL-1', status: 'SUBMITTED', resultCode: null },
    ]);

    writeFileSync(
      join(resultDir, 'netco-result.csv'),
      codec.encode([{ paymentRef: 'PL-1', status: 'SUCCESS', resultCode: 'R-1' }]),
    );
    await expect(worker.runOnce()).resolves.toEqual({ submitted: 0, processed: 1 });
    expect(items[0]).toMatchObject({ rowStatus: 'SUCCESS', resultCode: 'R-1' });
  });

  it('expires and invalidates catalog cache entries', () => {
    const cache = new BillerCatalogCache(1000);
    cache.set('biller:1', { billerId: '1' }, 0);
    expect(cache.get('biller:1', 999)).toEqual({ billerId: '1' });
    expect(cache.get('biller:1', 1000)).toBeNull();

    cache.set('biller:2', { billerId: '2' }, 0);
    cache.invalidate('biller:2');
    expect(cache.get('biller:2', 0)).toBeNull();
  });
});
