import { jest } from '@jest/globals';
import type { ConfigService } from '@paylink/platform';
import { PrismaService } from '../../apps/s1-access-security/src/database/prisma.service';
import { LeaseService } from '../../apps/s1-access-security/src/ownership/lease.service';
import { PrismaServiceLeaseRepository } from '../../apps/s1-access-security/src/ownership/repositories/service-lease.repository';

/**
 * Runs only against a real Postgres with S1's migrations applied:
 *   INTEGRATION_DATABASE_URL=postgresql://... npm test -- --testPathPattern integration
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

// A real database engine may need longer than the 5s default on first connect.
jest.setTimeout(30_000);

describeDb('S3-REF-01 - lease fencing on Postgres', () => {
  let prisma: PrismaService;
  let leases: PrismaServiceLeaseRepository;
  let lease: LeaseService;

  beforeAll(async () => {
    prisma = new PrismaService({ get: () => url } as unknown as ConfigService);
    leases = new PrismaServiceLeaseRepository(prisma);
    lease = new LeaseService(leases);
    await prisma.serviceLease.deleteMany();
  });

  afterAll(async () => {
    await prisma.serviceLease.deleteMany();
    await prisma.$disconnect();
  });

  it('gives one owner the lease when two acquire concurrently', async () => {
    const now = new Date();
    const results = await Promise.all([
      lease.acquire('refunds', 's3', now),
      lease.acquire('refunds', 's2', now),
    ]);

    expect(results.filter((token) => token !== null)).toHaveLength(1);
    const current = await leases.current('refunds');
    expect(current?.owner).toBe(results[0] !== null ? 's3' : 's2');
  });

  it('rejects a competing owner until expiry, then takes over with a higher token', async () => {
    const now = new Date();
    const first = await lease.acquire('takeover', 's3', now);
    expect(first).toBe(1n);
    await expect(lease.acquire('takeover', 's2', now)).resolves.toBeNull();

    const afterExpiry = new Date(now.getTime() + 30_001);
    const second = await lease.acquire('takeover', 's2', afterExpiry);
    expect(second).toBe(2n);
    await expect(lease.isCurrent('takeover', first!, afterExpiry)).resolves.toBe(false);
    await expect(lease.isCurrent('takeover', second!, afterExpiry)).resolves.toBe(true);
  });

  it('renews only the current token and fences the stale owner', async () => {
    const now = new Date();
    const token = await lease.acquire('renew', 's3', now);

    await expect(lease.renew('renew', 's3', token!, now)).resolves.toBe(true);
    await expect(lease.renew('renew', 's2', token!, now)).resolves.toBe(false);
    await expect(lease.renew('renew', 's3', token! + 1n, now)).resolves.toBe(false);
  });

  it('is not current without a lease, and release hands it to the other owner', async () => {
    const now = new Date();

    await expect(lease.isCurrent('release', 1n, now)).resolves.toBe(false);

    const first = await lease.acquire('release', 's3', now);
    await lease.release('release', 's3');
    await expect(lease.isCurrent('release', first!, now)).resolves.toBe(false);

    const second = await lease.acquire('release', 's2', now);
    expect(second).toBe(first! + 1n);
    await expect(lease.isCurrent('release', second!, now)).resolves.toBe(true);
  });
});
