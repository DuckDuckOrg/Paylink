import { Injectable } from '@nestjs/common';
import type { Prisma, VelocityBlock } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface VelocityBlockInput {
  subjectType: string;
  subjectId: string;
  reason: string;
  attemptCount: number;
  windowStart: Date;
  windowEnd: Date;
}

/**
 * S4 owns velocity blocks. The block row and its audit row commit together;
 * Redis only holds the counter.
 */
export abstract class VelocityBlockRepository {
  abstract findActive(
    subjectType: string,
    subjectId: string,
    at?: Date,
  ): Promise<VelocityBlock | null>;
  abstract createWithAudit(input: VelocityBlockInput): Promise<VelocityBlock>;
}

@Injectable()
export class PrismaVelocityBlockRepository extends VelocityBlockRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findActive(
    subjectType: string,
    subjectId: string,
    at = new Date(),
  ): Promise<VelocityBlock | null> {
    return this.prisma.velocityBlock.findFirst({
      where: { subjectType, subjectId, windowEnd: { gt: at } },
      orderBy: { createdAt: 'desc' },
    });
  }

  createWithAudit(input: VelocityBlockInput): Promise<VelocityBlock> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const audit = await tx.auditRecord.create({
        data: {
          actorType: 'SYSTEM',
          actorId: '00000000-0000-0000-0000-000000000000',
          actorLabel: 'velocity-filter',
          action: 'VELOCITY_BLOCK',
          entityType: 'VelocityBlock',
          entityId: input.subjectId,
          reason: `${input.attemptCount} attempts in 60s`,
          occurredAt: now,
          retentionUntil: new Date(now.getFullYear() + 7, now.getMonth(), now.getDate()),
        },
      });

      return tx.velocityBlock.create({
        data: {
          ...input,
          auditId: audit.auditId,
        },
      });
    });
  }
}

export type { Prisma };
