import {
  RefundIntent,
  RefundRecoveryRepository,
} from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-recovery.repository';
import {
  RefundCredit,
  RefundResumePort,
} from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import {
  REFUND_RECOVERY_AFTER_MS,
  RefundRecoveryWorker,
  refundRetryDelayMs,
} from '../../apps/s3-payment-orchestration/src/payments/workers/refund-recovery.worker';

class FakeRecoveryRepository extends RefundRecoveryRepository {
  readonly completed: string[] = [];
  readonly attempts = new Map<string, number>();
  readonly nextAttempts: Date[] = [];
  readonly intents: RefundIntent[];
  lastLimit?: number;

  constructor(intents: RefundIntent[]) {
    super();
    this.intents = intents;
  }

  async findRecoverable(
    _now: Date,
    _requestedBefore: Date,
    maxAttempts: number,
    limit: number,
  ): Promise<RefundIntent[]> {
    this.lastLimit = limit;
    return this.intents
      .filter((intent) => {
        const attempts = this.attempts.get(intent.refundRequestId) ?? intent.attempts;
        return !this.completed.includes(intent.refundRequestId) && attempts < maxAttempts;
      })
      .map((intent) => ({
        ...intent,
        attempts: this.attempts.get(intent.refundRequestId) ?? intent.attempts,
      }))
      .slice(0, limit);
  }

  async complete(refundRequestId: string): Promise<void> {
    this.completed.push(refundRequestId);
  }

  async markAttempt(refundRequestId: string, _error: string, next: Date): Promise<void> {
    this.nextAttempts.push(next);
    this.attempts.set(refundRequestId, (this.attempts.get(refundRequestId) ?? 0) + 1);
  }
}

class FakeLedger extends RefundResumePort {
  readonly posted = new Set<string>();
  readonly credits: string[] = [];
  balance = 100;
  failAfterCredit = 0;
  failBeforeCredit = 0;

  async credit(intent: RefundIntent): Promise<RefundCredit> {
    if (this.failBeforeCredit > 0) {
      this.failBeforeCredit -= 1;
      throw new Error('timeout before commit');
    }
    if (!this.posted.has(intent.refundRequestId)) {
      this.posted.add(intent.refundRequestId);
      this.credits.push(intent.refundRequestId);
      this.balance -= 10;
    }
    if (this.failAfterCredit > 0) {
      this.failAfterCredit -= 1;
      throw new Error('timeout after commit');
    }
    return { ledgerTransactionId: `ledger-${intent.refundRequestId}` };
  }
}

const intent = (id: string): RefundIntent => ({
  refundRequestId: id,
  paymentRef: 'PL-1',
  attempts: 0,
});

const now = new Date('2026-12-10T12:00:00Z');
const after = new Date(now.getTime() + REFUND_RECOVERY_AFTER_MS + 1);

describe('S3-REF-02 - interrupted refund recovery', () => {
  it('completes once when the crash happens after the S2 credit', async () => {
    const repository = new FakeRecoveryRepository([intent('r1')]);
    const ledger = new FakeLedger();
    const worker = new RefundRecoveryWorker(repository, ledger);
    ledger.failAfterCredit = 1;

    await expect(worker.runOnce(after)).resolves.toBe(0);
    expect(ledger.balance).toBe(90);

    await expect(worker.runOnce(after)).resolves.toBe(1);
    expect(ledger.credits).toEqual(['r1']);
    expect(ledger.balance).toBe(90);
    expect(repository.completed).toEqual(['r1']);
  });

  it('credits once when the crash happens before the credit', async () => {
    const repository = new FakeRecoveryRepository([intent('r1')]);
    const ledger = new FakeLedger();
    const worker = new RefundRecoveryWorker(repository, ledger);
    ledger.failBeforeCredit = 1;

    await expect(worker.runOnce(after)).resolves.toBe(0);
    expect(ledger.balance).toBe(100);

    await expect(worker.runOnce(after)).resolves.toBe(1);
    expect(ledger.credits).toEqual(['r1']);
    expect(ledger.balance).toBe(90);
  });

  it('stops after the attempt cap and leaves the money untouched', async () => {
    const repository = new FakeRecoveryRepository([intent('poison')]);
    const ledger = new FakeLedger();
    const worker = new RefundRecoveryWorker(repository, ledger);
    ledger.failBeforeCredit = 10;

    for (let run = 0; run < 6; run += 1) {
      await worker.runOnce(after);
    }

    expect(repository.attempts.get('poison')).toBe(5);
    expect(repository.completed).toEqual([]);
    expect(ledger.balance).toBe(100);
  });

  it('backs off exponentially with a 30 minute cap', async () => {
    const repository = new FakeRecoveryRepository([intent('r1')]);
    const failing = new (class extends RefundResumePort {
      async credit(): Promise<RefundCredit> {
        throw new Error('S2 unavailable');
      }
    })();
    const worker = new RefundRecoveryWorker(repository, failing);

    await worker.runOnce(after);
    await worker.runOnce(after);

    expect(repository.nextAttempts).toEqual([
      new Date(after.getTime() + 60_000),
      new Date(after.getTime() + 120_000),
    ]);
    expect(refundRetryDelayMs(10)).toBe(30 * 60_000);
  });

  it('keeps going after one intent fails and counts only the completed ones', async () => {
    const repository = new FakeRecoveryRepository([intent('bad'), intent('good')]);
    const worker = new RefundRecoveryWorker(repository, new FakeLedger());
    let first = true;
    const flaky = new (class extends RefundResumePort {
      async credit(intent: RefundIntent): Promise<RefundCredit> {
        if (first) {
          first = false;
          throw new Error('S2 unavailable');
        }
        return { ledgerTransactionId: `ledger-${intent.refundRequestId}` };
      }
    })();

    await expect(new RefundRecoveryWorker(repository, flaky).runOnce(after)).resolves.toBe(1);
    expect(repository.attempts.get('bad')).toBe(1);
    expect(repository.completed).toEqual(['good']);

    await expect(worker.runOnce(after, 2)).resolves.toBe(1);
    expect(repository.lastLimit).toBe(2);
    expect(repository.completed).toEqual(['good', 'bad']);
  });
});
