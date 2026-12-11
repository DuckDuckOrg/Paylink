import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface LeaseRow {
  owner: string;
  fencingToken: bigint;
  expiresAt: Date;
}

/** One row per movable route; the token increments on every takeover. */
export abstract class ServiceLeaseRepository {
  abstract tryAcquire(
    name: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ): Promise<bigint | null>;
  abstract renew(
    name: string,
    owner: string,
    fencingToken: bigint,
    expiresAt: Date,
  ): Promise<boolean>;
  abstract current(name: string): Promise<LeaseRow | null>;
  abstract release(name: string, owner: string): Promise<void>;
}

@Injectable()
export class PrismaServiceLeaseRepository extends ServiceLeaseRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async tryAcquire(
    name: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ): Promise<bigint | null> {
    const rows = await this.prisma.$queryRaw<Array<{ fencing_token: bigint }>>`
      INSERT INTO "s1_access"."service_lease"
        ("name", "owner", "fencing_token", "expires_at", "updated_at")
      VALUES (${name}, ${owner}, 1, ${expiresAt}, ${now})
      ON CONFLICT ("name") DO UPDATE SET
        "owner" = EXCLUDED."owner",
        "fencing_token" = "s1_access"."service_lease"."fencing_token" + 1,
        "expires_at" = EXCLUDED."expires_at",
        "updated_at" = EXCLUDED."updated_at"
      WHERE "s1_access"."service_lease"."expires_at" < ${now}
         OR "s1_access"."service_lease"."owner" = EXCLUDED."owner"
      RETURNING "fencing_token"
    `;

    return rows[0]?.fencing_token ?? null;
  }

  async renew(
    name: string,
    owner: string,
    fencingToken: bigint,
    expiresAt: Date,
  ): Promise<boolean> {
    const updated = await this.prisma.serviceLease.updateMany({
      where: { name, owner, fencingToken },
      data: { expiresAt },
    });
    return updated.count === 1;
  }

  async current(name: string): Promise<LeaseRow | null> {
    const row = await this.prisma.serviceLease.findUnique({ where: { name } });
    return row
      ? { owner: row.owner, fencingToken: row.fencingToken, expiresAt: row.expiresAt }
      : null;
  }

  async release(name: string, owner: string): Promise<void> {
    await this.prisma.serviceLease.updateMany({
      where: { name, owner },
      data: { expiresAt: new Date(0) },
    });
  }
}
