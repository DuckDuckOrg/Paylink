import { jest } from '@jest/globals';
import { AuditRecordFactory } from '../../apps/s2-account-ledger/src/audit-trail/audit-record-factory.service';
import { AuditRetentionPolicy } from '../../apps/s2-account-ledger/src/audit-trail/audit-retention-policy.service';
import { BalanceProjectionRebuilder } from '../../apps/s2-account-ledger/src/account-ledger/balance-projection-rebuilder.service';
import { CustomerService } from '../../apps/s2-account-ledger/src/account-ledger/customer-service.service';
import { RefundEligibilityPolicy } from '../../apps/s2-account-ledger/src/account-ledger/refund-eligibility-policy.service';
import { UpgradeTierPolicy } from '../../apps/s2-account-ledger/src/account-ledger/upgrade-tier-policy.service';

describe('S2 domain services', () => {
  it('computes seven-year audit retention and expiry', () => {
    const policy = new AuditRetentionPolicy();
    const occurredAt = new Date('2026-01-01T00:00:00Z');
    const retentionUntil = policy.retentionUntil(occurredAt);

    expect(retentionUntil.getUTCFullYear()).toBe(2033);
    expect(policy.isExpired({ retentionUntil }, new Date('2032-12-31T00:00:00Z'))).toBe(false);
    expect(policy.isExpired({ retentionUntil }, retentionUntil)).toBe(true);
  });

  it('builds a complete audit draft with retention', () => {
    const factory = new AuditRecordFactory(new AuditRetentionPolicy());
    const draft = factory.create({
      actorType: 'STAFF',
      actorId: '00000000-0000-4000-8000-000000000099',
      action: 'LIMIT_RULE_CREATE',
      entityType: 'LimitRule',
      entityId: 'lr-1',
      occurredAt: new Date('2026-12-18T10:00:00Z'),
    });

    expect(draft.auditId).toMatch(/^[0-9a-f-]{36}$/);
    expect(draft.actorLabel).toContain('staff:');
    expect(draft.retentionUntil.getUTCFullYear()).toBe(2033);
  });

  it('gates refunds by owner, state, open request and deadline', () => {
    const policy = new RefundEligibilityPolicy();
    const payment = {
      state: 'COMPLETED',
      customerId: 'c-1',
      refundDeadline: new Date('2027-01-01T00:00:00Z'),
    };
    const now = new Date('2026-12-18T00:00:00Z');

    expect(policy.evaluate({ payment, requesterId: 'c-1', hasOpenRequest: false, now })).toEqual({
      eligible: true,
    });
    expect(policy.evaluate({ payment, requesterId: 'c-2', hasOpenRequest: false, now }).code).toBe(
      'FORBIDDEN',
    );
    expect(policy.evaluate({ payment, requesterId: 'c-1', hasOpenRequest: true, now }).code).toBe(
      'STATE_CONFLICT',
    );
    expect(
      policy.evaluate({
        payment: { ...payment, state: 'FAILED' },
        requesterId: 'c-1',
        hasOpenRequest: false,
        now,
      }).code,
    ).toBe('NOTHING_TO_REFUND');
    expect(
      policy.evaluate({
        payment: { ...payment, refundDeadline: new Date('2025-01-01T00:00:00Z') },
        requesterId: 'c-1',
        hasOpenRequest: false,
        now,
      }).code,
    ).toBe('REFUND_WINDOW_CLOSED');
  });

  it('keeps tier upgrades monotonic', () => {
    const policy = new UpgradeTierPolicy();
    expect(policy.canUpgrade('BASIC')).toBe(true);
    expect(policy.canUpgrade('VERIFIED')).toBe(false);
    expect(policy.nextTier('BASIC')).toBe('VERIFIED');
  });

  it('rebuilds the wallet projection from ledger balances', async () => {
    const saved: Array<Record<string, unknown>> = [];
    const ledger = {
      getBalances: jest.fn(async () => ({
        availableEgp: '10.50',
        heldEgp: '2.00',
        sourcePosition: 7n,
        rebuiltAt: new Date('2026-12-18T00:00:00Z'),
      })),
    };
    const projections = { save: jest.fn(async (row: Record<string, unknown>) => saved.push(row)) };
    const rebuilder = new BalanceProjectionRebuilder(ledger as never, projections as never);

    const result = await rebuilder.rebuild('w-1');
    expect(result).toMatchObject({ walletId: 'w-1', availableEgp: '10.50', heldEgp: '2.00' });
    expect(saved[0]).toMatchObject({ walletId: 'w-1', sourcePosition: 7n });
  });

  it('delegates customer tier upgrades to the upgrade service', async () => {
    const upgrades = { upgrade: jest.fn(async () => ({ verificationTier: 'VERIFIED' })) };
    const service = new CustomerService(upgrades as never, {} as never);

    await expect(service.upgradeTier('c-1', 'doc', 'staff-1')).resolves.toEqual({
      verificationTier: 'VERIFIED',
    });
    expect(upgrades.upgrade).toHaveBeenCalledWith('c-1', 'doc', 'staff-1');
  });
});
