import {
  LeaseService,
  LEASE_TTL_MS,
} from '../../apps/s1-access-security/src/ownership/lease.service';
import {
  LeaseRow,
  ServiceLeaseRepository,
} from '../../apps/s1-access-security/src/ownership/repositories/service-lease.repository';

class FakeLeaseRepository extends ServiceLeaseRepository {
  row?: LeaseRow;

  async tryAcquire(
    _name: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ): Promise<bigint | null> {
    if (!this.row) {
      this.row = { owner, fencingToken: 1n, expiresAt };
      return 1n;
    }
    if (this.row.expiresAt > now && this.row.owner !== owner) {
      return null;
    }
    const fencingToken = this.row.fencingToken + 1n;
    this.row = { owner, fencingToken, expiresAt };
    return fencingToken;
  }

  async renew(
    _name: string,
    owner: string,
    fencingToken: bigint,
    expiresAt: Date,
  ): Promise<boolean> {
    if (!this.row || this.row.owner !== owner || this.row.fencingToken !== fencingToken) {
      return false;
    }
    this.row.expiresAt = expiresAt;
    return true;
  }

  async current(_name: string): Promise<LeaseRow | null> {
    return this.row ?? null;
  }

  async release(_name: string, owner: string): Promise<void> {
    if (this.row?.owner === owner) {
      this.row.expiresAt = new Date(0);
    }
  }
}

const at = (ms: number) => new Date(ms);

describe('S3-REF-01 - refund owner lease', () => {
  it('gives the first candidate the lease and fences the second', async () => {
    const repository = new FakeLeaseRepository();
    const lease = new LeaseService(repository);
    const now = at(1_000_000);

    await expect(lease.acquire('refunds', 's3', now)).resolves.toBe(1n);
    await expect(lease.acquire('refunds', 's2', now)).resolves.toBeNull();
    await expect(lease.isCurrent('refunds', 1n, now)).resolves.toBe(true);
  });

  it('lets a candidate take over after expiry with a higher fencing token', async () => {
    const repository = new FakeLeaseRepository();
    const lease = new LeaseService(repository);
    const now = at(1_000_000);

    const first = await lease.acquire('refunds', 's3', now);
    const afterExpiry = at(now.getTime() + LEASE_TTL_MS + 1);
    const second = await lease.acquire('refunds', 's2', afterExpiry);

    expect(first).toBe(1n);
    expect(second).toBe(2n);
    await expect(lease.isCurrent('refunds', first!, afterExpiry)).resolves.toBe(false);
    await expect(lease.isCurrent('refunds', second!, afterExpiry)).resolves.toBe(true);
  });

  it('renews only for the current owner and token', async () => {
    const repository = new FakeLeaseRepository();
    const lease = new LeaseService(repository);
    const now = at(1_000_000);
    const token = await lease.acquire('refunds', 's3', now);

    await expect(lease.renew('refunds', 's3', token!, now)).resolves.toBe(true);
    await expect(lease.renew('refunds', 's2', token!, now)).resolves.toBe(false);
    await expect(lease.renew('refunds', 's3', 99n, now)).resolves.toBe(false);
  });

  it('is not current without a lease and after release', async () => {
    const repository = new FakeLeaseRepository();
    const lease = new LeaseService(repository);
    const now = at(1_000_000);

    await expect(lease.isCurrent('refunds', 1n, now)).resolves.toBe(false);

    const token = await lease.acquire('refunds', 's3', now);
    await lease.release('refunds', 's3');
    await expect(lease.isCurrent('refunds', token!, now)).resolves.toBe(false);
  });

  it('lets the other owner take over after a release with a higher token', async () => {
    const repository = new FakeLeaseRepository();
    const lease = new LeaseService(repository);
    const now = at(1_000_000);

    const first = await lease.acquire('refunds', 's3', now);
    await lease.release('refunds', 's3');
    const second = await lease.acquire('refunds', 's2', now);

    expect(second).toBe(first! + 1n);
    await expect(lease.isCurrent('refunds', first!, now)).resolves.toBe(false);
  });

  it('fences the previous token when the same owner re-acquires', async () => {
    const repository = new FakeLeaseRepository();
    const lease = new LeaseService(repository);
    const now = at(1_000_000);

    const first = await lease.acquire('refunds', 's3', now);
    const second = await lease.acquire('refunds', 's3', now);

    expect(second).toBe(first! + 1n);
    await expect(lease.isCurrent('refunds', first!, now)).resolves.toBe(false);
    await expect(lease.isCurrent('refunds', second!, now)).resolves.toBe(true);
  });
});
