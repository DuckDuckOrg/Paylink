import { createHash } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { RegistrationDataRepository } from './ports/registration-data.port';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';
import { S2AuditRepository } from './ports/registration-audit.repository';
import { S2OutboxEventRepository } from './ports/outbox-event.repository';

@Injectable()
export class UpgradeTierService {
  constructor(
    private readonly uow: RegistrationUnitOfWork,
    private readonly data: RegistrationDataRepository,
    private readonly audit: S2AuditRepository,
    private readonly outbox: S2OutboxEventRepository,
  ) {}

  upgrade(customerId: string, evidence: string, actorId: string): Promise<unknown> {
    const now = new Date();
    const evidenceHash = createHash('sha256').update(evidence, 'utf8').digest('hex');

    return this.uow.run(async (tx) => {
      const customer = await this.data.lockCustomer(customerId, tx);
      if (!customer) {
        throw new NotFoundException('Customer not found');
      }
      // Monotonic: a repeat returns the current view without a new audit/evidence row.
      if (customer.verificationTier === 'VERIFIED') {
        return this.toView(customer);
      }

      const auditRecord = await this.audit.append(
        {
          actorType: 'STAFF',
          actorId,
          actorLabel: 'support:upgrade-tier',
          action: 'CUSTOMER_TIER_UPGRADED',
          entityType: 'CUSTOMER',
          entityId: customerId,
          reason: `evidence_hash:${evidenceHash}`,
          occurredAt: now,
        },
        tx,
      );

      try {
        await this.data.markEvidenceUsed(evidenceHash, customerId, auditRecord.auditId, tx);
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') {
          throw new ConflictException('Verification evidence already used');
        }
        throw err;
      }

      const updated = await this.data.upgradeCustomer(customerId, tx);

      await this.outbox.append(
        {
          eventType: 'CustomerTierUpgraded',
          aggregateType: 'Customer',
          aggregateId: customerId,
          payload: {
            customerId,
            verificationTier: 'VERIFIED',
            evidenceHash,
            auditId: auditRecord.auditId,
            occurredAt: now.toISOString(),
          },
          occurredAt: now,
        },
        tx,
      );

      return this.toView(updated);
    });
  }

  private toView(customer: {
    customerId: string;
    phone: string;
    fullName: string;
    verificationTier: string;
    accountStatus: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      customerId: customer.customerId,
      phone: customer.phone,
      fullName: customer.fullName,
      verificationTier: customer.verificationTier,
      accountStatus: customer.accountStatus,
      createdAt: customer.createdAt.toISOString(),
      updatedAt: customer.updatedAt.toISOString(),
    };
  }
}
