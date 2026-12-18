import { Injectable } from '@nestjs/common';
import { Prisma, type SagaStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface SagaStepDefinition {
  step: string;
  compensation?: string;
}

export interface SagaRecord {
  sagaId: string;
  sagaType: string;
  paymentRef: string;
  status: SagaStatus;
  steps: Array<{ step: string; status: string }>;
}

/**
 * Port over the saga tables. A step is idempotent by `(sagaId, step)`: the
 * owning service's ledger keys its effect the same way, so re-running an
 * unacknowledged step after a crash applies the effect once.
 */
export abstract class SagaRepository {
  abstract start(
    sagaType: string,
    paymentRef: string,
    steps: SagaStepDefinition[],
  ): Promise<SagaRecord>;
  abstract find(sagaType: string, paymentRef: string): Promise<SagaRecord | null>;
  abstract findById(sagaId: string): Promise<SagaRecord | null>;
  abstract setStatus(sagaId: string, status: SagaStatus): Promise<void>;
  abstract startStep(sagaId: string, step: string): Promise<void>;
  abstract completeStep(sagaId: string, step: string): Promise<void>;
  abstract failStep(sagaId: string, step: string): Promise<void>;
  abstract completeCompensation(sagaId: string, step: string): Promise<void>;
}

@Injectable()
export class PrismaSagaRepository extends SagaRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async start(
    sagaType: string,
    paymentRef: string,
    steps: SagaStepDefinition[],
  ): Promise<SagaRecord> {
    const existing = await this.find(sagaType, paymentRef);
    if (existing) {
      return existing;
    }

    try {
      return await this.prisma.sagaInstance.create({
        data: {
          sagaType,
          paymentRef,
          status: 'STARTED',
          steps: {
            create: steps.map((definition) => ({
              step: definition.step,
              status: 'PENDING',
              compensation: definition.compensation ?? null,
            })),
          },
        },
        include: { steps: { select: { step: true, status: true } } },
      });
    } catch (error) {
      // Two workers may start the same saga at once; the loser reads the
      // winner's row instead of failing the money step.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await this.find(sagaType, paymentRef);
        if (raced) {
          return raced;
        }
      }
      throw error;
    }
  }

  async find(sagaType: string, paymentRef: string): Promise<SagaRecord | null> {
    return this.prisma.sagaInstance.findUnique({
      where: { sagaType_paymentRef: { sagaType, paymentRef } },
      include: { steps: { select: { step: true, status: true } } },
    });
  }

  async findById(sagaId: string): Promise<SagaRecord | null> {
    return this.prisma.sagaInstance.findUnique({
      where: { sagaId },
      include: { steps: { select: { step: true, status: true } } },
    });
  }

  async setStatus(sagaId: string, status: SagaStatus): Promise<void> {
    await this.prisma.sagaInstance.update({ where: { sagaId }, data: { status } });
  }

  async startStep(sagaId: string, step: string): Promise<void> {
    await this.prisma.sagaStep.updateMany({
      where: { sagaId, step, status: { notIn: ['DONE', 'COMPENSATED'] } },
      data: { status: 'RUNNING', attempts: { increment: 1 } },
    });
  }

  async completeStep(sagaId: string, step: string): Promise<void> {
    await this.prisma.sagaStep.updateMany({
      where: { sagaId, step },
      data: { status: 'DONE' },
    });
  }

  async failStep(sagaId: string, step: string): Promise<void> {
    await this.prisma.sagaStep.updateMany({
      where: { sagaId, step },
      data: { status: 'FAILED' },
    });
  }

  async completeCompensation(sagaId: string, step: string): Promise<void> {
    await this.prisma.sagaStep.updateMany({
      where: { sagaId, step },
      data: { status: 'COMPENSATED' },
    });
  }
}
