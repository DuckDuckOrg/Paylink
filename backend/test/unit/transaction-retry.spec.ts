import { jest } from '@jest/globals';
import {
  TransactionRetryExhaustedError,
  withTransactionRetry,
} from '../../platform/src/database/with-transaction-retry';

const conflict = (code = '40001') => Object.assign(new Error('conflict'), { code });

describe('withTransactionRetry', () => {
  it('retries a serialization conflict once and returns the success', async () => {
    const run = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(conflict())
      .mockResolvedValueOnce('committed');
    const sleep = jest.fn(async () => {});

    await expect(withTransactionRetry(run, { sleep })).resolves.toBe('committed');
    expect(run).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('retries the Prisma write-conflict code too', async () => {
    const run = jest
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(conflict('P2034'))
      .mockResolvedValueOnce(1);

    await expect(withTransactionRetry(run, { sleep: async () => {} })).resolves.toBe(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('retries deadlock and lock-timeout codes under READ COMMITTED', async () => {
    const run = jest
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(conflict('40P01'))
      .mockRejectedValueOnce(conflict('55P03'))
      .mockResolvedValueOnce(7);

    await expect(withTransactionRetry(run, { sleep: async () => {} })).resolves.toBe(7);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('never retries a business error', async () => {
    const error = Object.assign(new Error('insufficient funds'), { code: '422' });
    const run = jest.fn<() => Promise<void>>().mockRejectedValue(error);
    const sleep = jest.fn(async () => {});

    await expect(withTransactionRetry(run, { sleep })).rejects.toBe(error);
    expect(run).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('gives up after the attempt budget and keeps the last cause', async () => {
    const error = conflict();
    const run = jest.fn<() => Promise<void>>().mockRejectedValue(error);

    await expect(
      withTransactionRetry(run, { attempts: 2, sleep: async () => {} }),
    ).rejects.toMatchObject({ name: 'TransactionRetryExhaustedError', attempts: 2, cause: error });
    expect(run).toHaveBeenCalledTimes(2);
    expect(TransactionRetryExhaustedError).toBeDefined();
  });

  it('rejects an invalid attempt budget', async () => {
    await expect(withTransactionRetry(async () => 1, { attempts: 0 })).rejects.toBeInstanceOf(
      RangeError,
    );
  });
});
