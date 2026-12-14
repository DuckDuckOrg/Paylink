import { jest } from '@jest/globals';
import { PrismaAuthOtpChallengeRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-otp-challenge.repository';
import { PrismaWalletRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet.repository';
import { PrismaPaymentRepository } from '../../apps/s3-payment-orchestration/src/payments/repositories/payment.repository';
import { PrismaLimitRuleRepository } from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/limit-rule.repository';
import { PrismaBillerRepository } from '../../apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository';
import { PrismaNotificationTaskRepository } from '../../apps/s6-notification/src/notifications/repositories/notification-task.repository';
import { PrismaSettlementRecordRepository } from '../../apps/s7-reconciliation/src/reconciliation/repositories/settlement-record.repository';

interface Repository {
  findById(id: string): Promise<unknown>;
}
type RepositoryClass = new (prisma: never) => Repository;

const cases: Array<[string, RepositoryClass]> = [
  ['s2-account-ledger', PrismaWalletRepository as unknown as RepositoryClass],
  ['s3-payment-orchestration', PrismaPaymentRepository as unknown as RepositoryClass],
  ['s4-fraud-risk', PrismaLimitRuleRepository as unknown as RepositoryClass],
  ['s5-biller-integration', PrismaBillerRepository as unknown as RepositoryClass],
  ['s6-notification', PrismaNotificationTaskRepository as unknown as RepositoryClass],
  ['s7-reconciliation', PrismaSettlementRecordRepository as unknown as RepositoryClass],
];

describe('generated repositories', () => {
  it.each(cases)('%s delegates findById to its Prisma model', async (_service, Repository) => {
    const findUnique = jest.fn(async (args: { where: Record<string, string> }) => args);
    const prisma = new Proxy({}, { get: () => ({ findUnique }) });
    const repository = new Repository(prisma as never);

    await expect(repository.findById('row-1')).resolves.toEqual({
      where: expect.any(Object),
    });
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(Object.values(findUnique.mock.calls[0][0].where)).toContain('row-1');
  });

  it('s1-access-security maps an OTP challenge row to its entity', async () => {
    const row = {
      challengeId: 'c-1',
      actorId: 'a-1',
      purpose: 'LOGIN',
      action: null,
      sessionId: null,
      otpHash: 'hash',
      channel: 'PUSH',
      expiresAt: new Date('2026-12-14T00:00:00Z'),
      consumedAt: null,
      failedAttempts: 0,
      createdAt: new Date('2026-12-14T00:00:00Z'),
    };
    const findUnique = jest.fn(async () => row);
    const repository = new PrismaAuthOtpChallengeRepository({
      authOtpChallenge: { findUnique },
    } as never);

    await expect(repository.findById('c-1')).resolves.toMatchObject({
      challengeId: 'c-1',
      purpose: 'LOGIN',
      otpHash: 'hash',
    });
    expect(findUnique).toHaveBeenCalledWith({ where: { challengeId: 'c-1' } });
  });
});
