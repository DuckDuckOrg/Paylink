/**
 * Retries a transaction that failed on a transient conflict.
 *
 * Postgres reports `40001` (serialization_failure), `40P01` (deadlock_detected)
 * and `55P03` (lock_not_available); Prisma reports `P2034` (write conflict or
 * deadlock). All mean "re-read and try again", never "the business rule
 * failed". Anything else is rethrown on the first attempt.
 */
const RETRYABLE_CODES = new Set(['40001', '40P01', '55P03', 'P2034']);

export interface TransactionRetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  isRetryable?: (error: unknown) => boolean;
}

export class TransactionRetryExhaustedError extends Error {
  constructor(
    readonly attempts: number,
    readonly cause: unknown,
  ) {
    super(`transaction still conflicting after ${attempts} attempts`);
    this.name = 'TransactionRetryExhaustedError';
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const record = error as { code?: unknown; meta?: { code?: unknown } };
  if (typeof record.code === 'string') return record.code;
  return typeof record.meta?.code === 'string' ? record.meta.code : undefined;
}

export function isRetryableTransactionError(error: unknown): boolean {
  const code = errorCode(error);
  return code !== undefined && RETRYABLE_CODES.has(code);
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function withTransactionRetry<T>(
  run: () => Promise<T>,
  options: TransactionRetryOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 10;
  const sleep = options.sleep ?? defaultSleep;
  const isRetryable = options.isRetryable ?? isRetryableTransactionError;

  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new RangeError('attempts must be a positive integer');
  }

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= attempts || !isRetryable(error)) {
        if (attempt >= attempts && isRetryable(error)) {
          throw new TransactionRetryExhaustedError(attempts, error);
        }
        throw error;
      }
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
}
