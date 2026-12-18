import { PrismaPaymentUnitOfWork } from '../../apps/s3-payment-orchestration/src/payments/repositories/prisma-unit-of-work';
import type { PrismaService } from '../../apps/s3-payment-orchestration/src/database/prisma.service';

/** A Prisma stand-in that fails the first calls with a chosen error code. */
class FlakyPrisma {
  calls = 0;
  readonly failures: number;
  readonly code: string;

  constructor(failures = 1, code = 'P2034') {
    this.failures = failures;
    this.code = code;
  }

  async $transaction<T>(work: (client: unknown) => Promise<T>): Promise<T> {
    this.calls += 1;
    // The work runs inside the transaction; a conflict aborts it afterwards,
    // exactly like Postgres rolling back a serialization failure.
    const result = await work({ marker: true });
    if (this.calls <= this.failures) {
      const error = new Error(`prisma ${this.code}`) as Error & { code?: string };
      error.code = this.code;
      throw error;
    }
    return result;
  }
}

const unitOfWork = (prisma: FlakyPrisma): PrismaPaymentUnitOfWork =>
  new PrismaPaymentUnitOfWork(prisma as unknown as PrismaService);

describe('S3-PAY-03 - payment unit of work', () => {
  it('S3-PAY-03 - retries a transient Prisma conflict and commits once', async () => {
    const prisma = new FlakyPrisma(1, 'P2034');
    let runs = 0;

    const result = await unitOfWork(prisma).run(async (transaction) => {
      runs += 1;
      expect(transaction.handle).toEqual({ marker: true });
      return 'committed';
    });

    expect(result).toBe('committed');
    expect(prisma.calls).toBe(2);
    // The aborted attempt is replayed in full, so the work runs twice.
    expect(runs).toBe(2);
  });

  it('S3-PAY-03 - does not retry a business error', async () => {
    const prisma = new FlakyPrisma(1, 'P2002');

    await expect(unitOfWork(prisma).run(async () => 'never')).rejects.toThrow('prisma P2002');
    expect(prisma.calls).toBe(1);
  });
});
