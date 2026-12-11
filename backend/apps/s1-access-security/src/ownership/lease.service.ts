import { Injectable } from '@nestjs/common';
import { LeaseRow, ServiceLeaseRepository } from './repositories/service-lease.repository';

export const LEASE_TTL_MS = 30_000;

/**
 * A movable route may only be written by the lease holder. The fencing token
 * increments on takeover, so a paused old owner cannot commit with a stale one.
 */
@Injectable()
export class LeaseService {
  constructor(private readonly leases: ServiceLeaseRepository) {}

  acquire(name: string, owner: string, now = new Date()): Promise<bigint | null> {
    return this.leases.tryAcquire(name, owner, now, this.expiresAt(now));
  }

  renew(name: string, owner: string, token: bigint, now = new Date()): Promise<boolean> {
    return this.leases.renew(name, owner, token, this.expiresAt(now));
  }

  async isCurrent(name: string, token: bigint, now = new Date()): Promise<boolean> {
    const current: LeaseRow | null = await this.leases.current(name);
    return current !== null && current.fencingToken === token && current.expiresAt > now;
  }

  release(name: string, owner: string): Promise<void> {
    return this.leases.release(name, owner);
  }

  private expiresAt(now: Date): Date {
    return new Date(now.getTime() + LEASE_TTL_MS);
  }
}
