import { Injectable, Logger } from '@nestjs/common';
import {
  SagaRepository,
  type SagaRecord,
  type SagaStepDefinition,
} from './repositories/saga.repository';

export interface SagaStepContext {
  sagaId: string;
  step: string;
  paymentRef: string;
}

/** `UNKNOWN` means the money outcome is not known yet: keep the hold. */
export type SagaStepOutcome = 'DONE' | 'UNKNOWN';

export interface SagaStepHandler extends SagaStepDefinition {
  execute(context: SagaStepContext): Promise<SagaStepOutcome>;
  compensate(context: SagaStepContext): Promise<void>;
}

export interface SagaDefinition {
  sagaType: string;
  paymentRef: string;
  steps: SagaStepHandler[];
}

const TERMINAL = new Set(['COMPLETED', 'COMPENSATED', 'FAILED', 'UNKNOWN']);

/**
 * Executes a saga step-by-step and resumes after a crash.
 *
 * A step that is already `DONE` is skipped. A step left `RUNNING` (the process
 * died after the remote effect committed) is executed again; the owning
 * service keys the effect by `(sagaId, step)`, so the retry applies once.
 */
@Injectable()
export class SagaCoordinator {
  private readonly logger = new Logger(SagaCoordinator.name);

  constructor(private readonly repository: SagaRepository) {}

  async run(definition: SagaDefinition): Promise<SagaRecord> {
    const started = await this.repository.start(
      definition.sagaType,
      definition.paymentRef,
      definition.steps,
    );

    if (TERMINAL.has(started.status)) {
      return started;
    }

    const done: string[] = [];

    for (const handler of definition.steps) {
      const step = started.steps.find((candidate) => candidate.step === handler.step);
      if (step?.status === 'DONE') {
        done.push(handler.step);
        continue;
      }
      if (step?.status === 'COMPENSATED') {
        continue;
      }

      await this.repository.startStep(started.sagaId, handler.step);

      let outcome: SagaStepOutcome;
      try {
        outcome = await handler.execute(this.context(started, handler.step));
      } catch (error) {
        await this.repository.failStep(started.sagaId, handler.step);
        await this.compensate(started, definition.steps, done);
        this.logger.warn(
          `${definition.sagaType}/${definition.paymentRef} failed: ${String(error)}`,
        );
        return (await this.repository.find(definition.sagaType, definition.paymentRef))!;
      }

      if (outcome === 'UNKNOWN') {
        await this.repository.setStatus(started.sagaId, 'UNKNOWN');
        return (await this.repository.find(definition.sagaType, definition.paymentRef))!;
      }

      await this.repository.completeStep(started.sagaId, handler.step);
      done.push(handler.step);
    }

    await this.repository.setStatus(started.sagaId, 'COMPLETED');
    return (await this.repository.find(definition.sagaType, definition.paymentRef))!;
  }

  private context(saga: SagaRecord, step: string): SagaStepContext {
    return { sagaId: saga.sagaId, step, paymentRef: saga.paymentRef };
  }

  /** True when this money saga was started for the payment. */
  async exists(sagaType: string, paymentRef: string): Promise<boolean> {
    return (await this.repository.find(sagaType, paymentRef)) !== null;
  }

  /** Marks an UNKNOWN saga resolved after `readStep` proved the effect committed. */
  async markCompleted(sagaType: string, paymentRef: string): Promise<void> {
    const saga = await this.repository.find(sagaType, paymentRef);
    if (saga) {
      await this.repository.setStatus(saga.sagaId, 'COMPLETED');
    }
  }

  /** Marks an UNKNOWN saga abandoned after `readStep` proved nothing committed. */
  async markCompensated(sagaType: string, paymentRef: string): Promise<void> {
    const saga = await this.repository.find(sagaType, paymentRef);
    if (saga) {
      await this.repository.setStatus(saga.sagaId, 'COMPENSATED');
    }
  }

  private async compensate(
    saga: SagaRecord,
    handlers: SagaStepHandler[],
    done: string[],
  ): Promise<void> {
    await this.repository.setStatus(saga.sagaId, 'COMPENSATING');

    for (const step of [...done].reverse()) {
      const handler = handlers.find((candidate) => candidate.step === step);
      if (!handler?.compensation) {
        continue;
      }
      await handler.compensate(this.context(saga, step));
      await this.repository.completeCompensation(saga.sagaId, step);
    }

    await this.repository.setStatus(saga.sagaId, 'COMPENSATED');
  }
}
