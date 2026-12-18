import { Money } from '@paylink/platform';
import type { RefundRequestView } from '../../apps/s3-payment-orchestration/src/payments/domain/payment-detail';
import {
  RefundIntent,
  RefundRecoveryRepository,
} from '../../apps/s3-payment-orchestration/src/payments/repositories/refund-recovery.repository';
import {
  RefundCredit,
  RefundResumePort,
} from '../../apps/s3-payment-orchestration/src/payments/ports/refund-resume.port';
import {
  CompleteRefundInput,
  RefundCompletionPort,
} from '../../apps/s3-payment-orchestration/src/payments/refund-completion.service';
import {
  REFUND_RECOVERY_AFTER_MS,
  RefundRecoveryWorker,
  refundRetryDelayMs,
} from '../../apps/s3-payment-orchestration/src/payments/workers/refund-recovery.worker';

class FakeRecoveryRepository extends RefundRecoveryRepository {
  readonly attempts = new Map<string, number>();
  readonly nextAttempts: Date[] = [];
  lastLimit?: number;

  constructor(
    readonly intents: RefundIntent[],
    private readonly settled: Set<string>,
  ) {
    super();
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
        return !this.settled.has(intent.refundRequestId) && attempts < maxAttempts;
      })
      .map((intent) => ({
        ...intent,
        attempts: this.attempts.get(intent.refundRequestId) ?? intent.attempts,
      }))
      .slice(0, limit);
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

class FakeCompletion extends RefundCompletionPort {
  readonly completed: string[] = [];
  readonly ledgerIds: string[] = [];
  failNext = false;

  constructor(private readonly settled: Set<string>) {
    super();
  }

  async commissionFor(): Promise<Money> {
    return Money.zero;
  }

  async assertCreditable(): Promise<void> {}

  async completeAfterCredit(input: CompleteRefundInput): Promise<RefundRequestView | null> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('T17 failed');
    }
    this.completed.push(input.refundRequestId);
    this.ledgerIds.push(input.ledgerTransactionId);
    this.settled.add(input.refundRequestId);
    return {} as RefundRequestView;
  }
}

const intent = (id: string): RefundIntent => ({
  refundRequestId: id,
  paymentRef: 'PL-1',
  attempts: 0,
});

const now = new Date('2026-12-10T12:00:00Z');
const after = new Date(now.getTime() + REFUND_RECOVERY_AFTER_MS + 1);

function arrange(ids: string[]) {
  const settled = new Set<string>();
  const repository = new FakeRecoveryRepository(ids.map(intent), settled);
  const ledger = new FakeLedger();
  const completion = new FakeCompletion(settled);
  const worker = new RefundRecoveryWorker(repository, ledger, completion);
  return { repository, ledger, completion, worker };
}

describe('S3-REF-02 - interrupted refund recovery', () => {
  it('S3-REF-02 - recovery completes T17 after a committed credit', async () => {
    const { ledger, completion, worker } = arrange(['r1']);

    await expect(worker.runOnce(after)).resolves.toBe(1);

    expect(ledger.credits).toEqual(['r1']);
    expect(completion.completed).toEqual(['r1']);
    expect(completion.ledgerIds).toEqual(['ledger-r1']);
  });

  it('S3-REF-02 - completes once when the crash happens after the S2 credit', async () => {
    const { ledger, completion, worker } = arrange(['r1']);
    ledger.failAfterCredit = 1;

    await expect(worker.runOnce(after)).resolves.toBe(0);
    expect(ledger.balance).toBe(90);
    expect(completion.completed).toEqual([]);

    await expect(worker.runOnce(after)).resolves.toBe(1);
    expect(ledger.credits).toEqual(['r1']);
    expect(ledger.balance).toBe(90);
    expect(completion.completed).toEqual(['r1']);
  });

  it('S3-REF-02 - credits once when the crash happens before the credit', async () => {
    const { ledger, worker } = arrange(['r1']);
    ledger.failBeforeCredit = 1;

    await expect(worker.runOnce(after)).resolves.toBe(0);
    expect(ledger.balance).toBe(100);

    await expect(worker.runOnce(after)).resolves.toBe(1);
    expect(ledger.credits).toEqual(['r1']);
    expect(ledger.balance).toBe(90);
  });

  it('S3-REF-02 - recovery never credits a second time', async () => {
    const { ledger, completion, worker } = arrange(['r1']);

    await worker.runOnce(after);
    await worker.runOnce(after);

    expect(ledger.credits).toEqual(['r1']);
    expect(completion.completed).toEqual(['r1']);
  });

  it('S3-REF-02 - a failed T17 records an attempt and leaves the request open', async () => {
    const { repository, completion, worker } = arrange(['r1']);
    completion.failNext = true;

    await expect(worker.runOnce(after)).resolves.toBe(0);

    expect(repository.attempts.get('r1')).toBe(1);
    expect(completion.completed).toEqual([]);
  });

  it('S3-REF-02 - stops after the attempt cap and leaves the money untouched', async () => {
    const { repository, ledger, worker } = arrange(['poison']);
    ledger.failBeforeCredit = 10;

    for (let run = 0; run < 6; run += 1) {
      await worker.runOnce(after);
    }

    expect(repository.attempts.get('poison')).toBe(5);
    expect(ledger.balance).toBe(100);
  });

  it('S3-REF-02 - backs off exponentially with a 30 minute cap', async () => {
    const settled = new Set<string>();
    const repository = new FakeRecoveryRepository([intent('r1')], settled);
    const failing = new (class extends RefundResumePort {
      async credit(): Promise<RefundCredit> {
        throw new Error('S2 unavailable');
      }
    })();
    const completion = new FakeCompletion(settled);
    const worker = new RefundRecoveryWorker(repository, failing, completion);

    await worker.runOnce(after);
    await worker.runOnce(after);

    expect(repository.nextAttempts).toEqual([
      new Date(after.getTime() + 60_000),
      new Date(after.getTime() + 120_000),
    ]);
    expect(refundRetryDelayMs(10)).toBe(30 * 60_000);
  });

  it('S3-REF-02 - keeps going after one intent fails and counts only the completed ones', async () => {
    const { repository, worker } = arrange(['bad', 'good']);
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
    const settled = new Set<string>();
    const completion = new FakeCompletion(settled);

    await expect(
      new RefundRecoveryWorker(repository, flaky, completion).runOnce(after),
    ).resolves.toBe(1);
    expect(repository.attempts.get('bad')).toBe(1);
    expect(completion.completed).toEqual(['good']);

    await expect(worker.runOnce(after, 2)).resolves.toBe(2);
    expect(repository.lastLimit).toBe(2);
  });
});
