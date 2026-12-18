import { Injectable } from '@nestjs/common';
import type { AgentCommission, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { PaymentTransaction } from '../../payments/unit-of-work.port';
import { clientFor } from '../../payments/repositories/prisma-unit-of-work';

/** Commissions accrue per payment; a reversal is a second, linked row. */
export abstract class AgentCommissionRepository {
  abstract save(commission: AgentCommission): Promise<AgentCommission>;
  abstract findByPayment(
    paymentRef: string,
    transaction?: PaymentTransaction,
  ): Promise<AgentCommission[]>;
  abstract findMany(args?: Prisma.AgentCommissionFindManyArgs): Promise<AgentCommission[]>;
  abstract create(
    data: Prisma.AgentCommissionUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<AgentCommission>;
}

@Injectable()
export class PrismaAgentCommissionRepository extends AgentCommissionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  save(commission: AgentCommission): Promise<AgentCommission> {
    const { commissionId, ...data } = commission;
    return this.prisma.agentCommission.upsert({
      where: { commissionId },
      update: data,
      create: commission,
    });
  }

  findByPayment(paymentRef: string, transaction?: PaymentTransaction): Promise<AgentCommission[]> {
    return clientFor(this.prisma, transaction).agentCommission.findMany({
      where: { paymentRef },
      orderBy: { accruedAt: 'asc' },
    });
  }

  findMany(args?: Prisma.AgentCommissionFindManyArgs): Promise<AgentCommission[]> {
    return this.prisma.agentCommission.findMany(args);
  }

  create(
    data: Prisma.AgentCommissionUncheckedCreateInput,
    transaction?: PaymentTransaction,
  ): Promise<AgentCommission> {
    return clientFor(this.prisma, transaction).agentCommission.create({ data });
  }
}
