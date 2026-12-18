import { jest } from '@jest/globals';
import type { SagaStatus } from '@prisma/client';
import {
  SagaCoordinator,
  type SagaStepHandler,
} from '../../apps/s3-payment-orchestration/src/payments/saga-coordinator.service';
import {
  SagaRepository,
  type SagaRecord,
  type SagaStepDefinition,
} from '../../apps/s3-payment-orchestration/src/payments/repositories/saga.repository';

/** In-memory port so the coordinator runs without Prisma. */
class MemorySagaRepository extends SagaRepository {
  readonly sagas = new Map<string, SagaRecord>();
  /** Step whose acknowledgement fails once, simulating a crash after the effect. */
  failCompleteOnStep?: string;
  private nextId = 0;

  private key(sagaType: string, paymentRef: string): string {
    return `${sagaType}:${paymentRef}`;
  }

  private findOrThrow(sagaId: string): SagaRecord {
    const saga = [...this.sagas.values()].find((candidate) => candidate.sagaId === sagaId);
    if (!saga) throw new Error(`saga ${sagaId} not found`);
    return saga;
  }

  async start(
    sagaType: string,
    paymentRef: string,
    steps: SagaStepDefinition[],
  ): Promise<SagaRecord> {
    const existing = this.sagas.get(this.key(sagaType, paymentRef));
    if (existing) return existing;

    const saga: SagaRecord = {
      sagaId: `saga-${++this.nextId}`,
      sagaType,
      paymentRef,
      status: 'STARTED',
      steps: steps.map((step) => ({ step: step.step, status: 'PENDING' })),
    };
    this.sagas.set(this.key(sagaType, paymentRef), saga);
    return saga;
  }

  async find(sagaType: string, paymentRef: string): Promise<SagaRecord | null> {
    return this.sagas.get(this.key(sagaType, paymentRef)) ?? null;
  }

  async findById(sagaId: string): Promise<SagaRecord | null> {
    return [...this.sagas.values()].find((candidate) => candidate.sagaId === sagaId) ?? null;
  }

  async setStatus(sagaId: string, status: SagaStatus): Promise<void> {
    this.findOrThrow(sagaId).status = status;
  }

  async startStep(sagaId: string, step: string): Promise<void> {
    const target = this.findOrThrow(sagaId).steps.find((candidate) => candidate.step === step)!;
    target.status = 'RUNNING';
  }

  async completeStep(sagaId: string, step: string): Promise<void> {
    if (this.failCompleteOnStep === step) {
      this.failCompleteOnStep = undefined;
      throw new Error('process crashed before the step was acknowledged');
    }
    const target = this.findOrThrow(sagaId).steps.find((candidate) => candidate.step === step)!;
    target.status = 'DONE';
  }

  async failStep(sagaId: string, step: string): Promise<void> {
    const target = this.findOrThrow(sagaId).steps.find((candidate) => candidate.step === step)!;
    target.status = 'FAILED';
  }

  async completeCompensation(sagaId: string, step: string): Promise<void> {
    const target = this.findOrThrow(sagaId).steps.find((candidate) => candidate.step === step)!;
    target.status = 'COMPENSATED';
  }
}

/** A handler that mimics S2: the effect is unique per (sagaId, step). */
function handler(
  step: string,
  effects: Set<string>,
  options: { compensation?: string; outcome?: 'DONE' | 'UNKNOWN'; error?: Error } = {},
): SagaStepHandler {
  return {
    step,
    compensation: options.compensation,
    async execute({ sagaId }) {
      if (options.error) throw options.error;
      effects.add(`${sagaId}:${step}`);
      return options.outcome ?? 'DONE';
    },
    async compensate({ sagaId }) {
      effects.delete(`${sagaId}:${step}`);
    },
  };
}

describe('S3-PAY-03 - payment saga steps are resumable and money-safe', () => {
  it('executes hold then settle and completes the saga', async () => {
    const repository = new MemorySagaRepository();
    const effects = new Set<string>();
    const coordinator = new SagaCoordinator(repository);

    const saga = await coordinator.run({
      sagaType: 'payment',
      paymentRef: 'PL-1',
      steps: [handler('hold_funds', effects), handler('settle_funds', effects)],
    });

    expect(saga.status).toBe('COMPLETED');
    expect(saga.steps.map((step) => step.status)).toEqual(['DONE', 'DONE']);
    expect(effects.size).toBe(2);
  });

  it('applies a step once when the process dies after the effect and before the ack', async () => {
    const repository = new MemorySagaRepository();
    const effects = new Set<string>();
    const coordinator = new SagaCoordinator(repository);
    const definition = {
      sagaType: 'payment',
      paymentRef: 'PL-1',
      steps: [handler('hold_funds', effects), handler('settle_funds', effects)],
    };

    repository.failCompleteOnStep = 'hold_funds';

    await expect(coordinator.run(definition)).rejects.toThrow('process crashed');
    // The effect committed; the step is still RUNNING because the ack was lost.
    expect(effects.size).toBe(1);

    const resumed = await coordinator.run(definition);

    expect(resumed.status).toBe('COMPLETED');
    expect(effects.size).toBe(2);
    // The hold was replayed idempotently, not doubled.
    expect([...effects].filter((key) => key.endsWith(':hold_funds'))).toHaveLength(1);
  });

  it('runs the named compensation in reverse when a later step fails', async () => {
    const repository = new MemorySagaRepository();
    const effects = new Set<string>();
    const compensated: string[] = [];
    const coordinator = new SagaCoordinator(repository);
    const hold = handler('hold_funds', effects, { compensation: 'release_hold' });
    hold.compensate = async ({ sagaId }) => {
      compensated.push('release_hold');
      effects.delete(`${sagaId}:hold_funds`);
    };

    const saga = await coordinator.run({
      sagaType: 'payment',
      paymentRef: 'PL-1',
      steps: [hold, handler('settle_funds', effects, { error: new Error('biller rejected') })],
    });

    expect(saga.status).toBe('COMPENSATED');
    expect(compensated).toEqual(['release_hold']);
    expect(saga.steps).toEqual([
      { step: 'hold_funds', status: 'COMPENSATED' },
      { step: 'settle_funds', status: 'FAILED' },
    ]);
    expect(effects.size).toBe(0);
  });

  it('keeps the hold when a step outcome is UNKNOWN', async () => {
    const repository = new MemorySagaRepository();
    const effects = new Set<string>();
    const compensated = jest.fn<() => Promise<void>>();
    const coordinator = new SagaCoordinator(repository);
    const hold = handler('hold_funds', effects, { compensation: 'release_hold' });
    hold.compensate = compensated;

    const saga = await coordinator.run({
      sagaType: 'payment',
      paymentRef: 'PL-1',
      steps: [hold, handler('settle_funds', effects, { outcome: 'UNKNOWN' })],
    });

    expect(saga.status).toBe('UNKNOWN');
    expect(compensated).not.toHaveBeenCalled();
    expect(effects.has(`${saga.sagaId}:hold_funds`)).toBe(true);
  });

  it('does not run a terminal saga again', async () => {
    const repository = new MemorySagaRepository();
    const effects = new Set<string>();
    const coordinator = new SagaCoordinator(repository);
    const definition = {
      sagaType: 'payment',
      paymentRef: 'PL-1',
      steps: [handler('hold_funds', effects)],
    };

    await coordinator.run(definition);
    await coordinator.run(definition);

    expect(effects.size).toBe(1);
  });
});
