import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s2-account-ledger/src/database/prisma.service';
import { PrismaRegistrationAttemptRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-attempt.repository';
import { PrismaRegistrationDataRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-data.repository';
import { PrismaRegistrationAuditRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/prisma-registration-audit.repository';

/**
 * S2-1 repository evidence against a migrated Postgres.
 *   INTEGRATION_DATABASE_URL=postgresql://... npm run test:integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.setTimeout(30_000);

const config = { get: () => url } as unknown as ConfigService;

describeDb('S2-1 registration on Postgres', () => {
  it('S2-WALLET-01 - claiming the same normalized phone twice returns one attempt row', async () => {
    const prisma = new PrismaService(config);
    const repository = new PrismaRegistrationAttemptRepository(prisma);
    const phone = `010${Date.now().toString().slice(-8)}`;

    try {
      const first = await repository.claim({
        normalizedPhone: phone,
        provisioningKeyCiphertext: `cipher-${randomUUID()}`,
        provisioningKeyVersion: 'v1',
        kid: 'k1',
        retentionUntil: new Date(Date.now() + 86_400_000),
      });
      const second = await repository.claim({
        normalizedPhone: phone,
        provisioningKeyCiphertext: `cipher-${randomUUID()}`,
        provisioningKeyVersion: 'v1',
        kid: 'k1',
        retentionUntil: new Date(Date.now() + 86_400_000),
      });

      expect(first.created).toBe(true);
      expect(second.created).toBe(false);
      expect(second.attempt.attemptId).toBe(first.attempt.attemptId);
      expect(second.attempt.status).toBe('PENDING_S1');
      // The stored ciphertext is the first claim's; a retry never overwrites it.
      expect(second.attempt.provisioningKeyCiphertext).toBe(
        first.attempt.provisioningKeyCiphertext,
      );

      await repository.markStatus(first.attempt.attemptId, 'S2_COMMITTED', {
        s1ActorId: randomUUID(),
      });
      await expect(repository.findByPhone(phone)).resolves.toMatchObject({
        status: 'S2_COMMITTED',
      });
    } finally {
      await prisma.registrationAttempt.deleteMany({ where: { normalizedPhone: phone } });
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-01 - the encrypted provisioning key has no uniqueness constraint', async () => {
    const prisma = new PrismaService(config);
    try {
      const indexes = await prisma.$queryRaw<Array<{ indexdef: string }>>`
        SELECT indexdef FROM pg_indexes
        WHERE schemaname = 's2_account' AND tablename = 'registration_attempt'
      `;
      const definitions = indexes.map((row) => row.indexdef).join('\n');
      expect(definitions).not.toMatch(/UNIQUE[^\n]*provisioning_key_ciphertext/);
      expect(definitions).toMatch(/UNIQUE[^\n]*normalized_phone/);
    } finally {
      await prisma.$disconnect();
    }
  });

  it('S2-WALLET-02 - verification evidence is globally single-use', async () => {
    const prisma = new PrismaService(config);
    const data = new PrismaRegistrationDataRepository(prisma);
    const auditRepository = new PrismaRegistrationAuditRepository(prisma);
    const actorId = randomUUID();
    const walletId = randomUUID();
    const phone = `011${Date.now().toString().slice(-8)}`;
    const evidenceHash = randomUUID().replace(/-/g, '').padEnd(64, '0');
    let auditId: string | undefined;

    try {
      const audit = await auditRepository.append({
        actorType: 'STAFF',
        actorId: randomUUID(),
        actorLabel: 'test:integration',
        action: 'CUSTOMER_TIER_UPGRADED',
        entityType: 'CUSTOMER',
        entityId: actorId,
        occurredAt: new Date(),
      });
      auditId = audit.auditId;

      const customer = await data.createRegistration(
        {
          actorId,
          phone,
          fullName: 'Integration Customer',
          nationalIdHash: 'b'.repeat(64),
          walletId,
          occurredAt: new Date(),
        },
        prisma,
      );

      await data.markEvidenceUsed(evidenceHash, customer.customerId, audit.auditId, prisma);
      await expect(
        data.markEvidenceUsed(evidenceHash, customer.customerId, audit.auditId, prisma),
      ).rejects.toMatchObject({ code: 'P2002' });
    } finally {
      await prisma.verificationEvidenceUse.deleteMany({ where: { evidenceHash } });
      await prisma.walletBalanceProjection.deleteMany({ where: { walletId } });
      await prisma.ledgerAccount.deleteMany({ where: { walletId } });
      await prisma.wallet.deleteMany({ where: { walletId } });
      await prisma.customer.deleteMany({ where: { customerId: actorId } });
      if (auditId) await prisma.auditRecord.deleteMany({ where: { auditId } });
      await prisma.$disconnect();
    }
  });
});
