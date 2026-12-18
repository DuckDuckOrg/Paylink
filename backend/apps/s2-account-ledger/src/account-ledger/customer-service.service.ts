import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { ActorContext, isSupport } from './actor-context';
import { SearchCustomersQueryDto } from './dto/accounts-wallet.dto';
import { CustomerRepository } from './repositories/customer.repository';
import { UpgradeTierService } from './upgrade-tier.service';

interface CustomerCursor {
  s: string;
  t: string;
  id: string;
}

const CURSOR_SCOPE = 'customers.list';

function encodeCursor(createdAt: Date, customerId: string): string {
  const payload: CustomerCursor = { s: CURSOR_SCOPE, t: createdAt.toISOString(), id: customerId };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(value: string): { createdAt: Date; customerId: string } {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Partial<CustomerCursor>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.s !== CURSOR_SCOPE ||
      typeof parsed.t !== 'string' ||
      typeof parsed.id !== 'string' ||
      !isUUID(parsed.id)
    ) {
      throw new Error('invalid cursor');
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime())) throw new Error('invalid cursor');
    return { createdAt, customerId: parsed.id };
  } catch {
    throw new BadRequestException('cursor is invalid');
  }
}

/** Keep the first three and last four digits; the picker never needs the full phone. */
export function maskPhone(phone: string): string {
  if (phone.length <= 7) return '*'.repeat(phone.length);
  return `${phone.slice(0, 3)}${'*'.repeat(phone.length - 7)}${phone.slice(-4)}`;
}

/** Customer-facing entry to the tier upgrade flow; the policy lives in S2. */
@Injectable()
export class CustomerService {
  constructor(
    private readonly upgrades: UpgradeTierService,
    private readonly customers: CustomerRepository,
  ) {}

  upgradeTier(customerId: string, evidence: string, actorId: string): Promise<unknown> {
    return this.upgrades.upgrade(customerId, evidence, actorId);
  }

  /**
   * Support/admin search the whole catalog; an agent must type at least three
   * characters so a customer list can never be enumerated from a terminal.
   */
  async search(query: SearchCustomersQueryDto, actor: ActorContext) {
    const staff = actor.actorType === 'STAFF';
    const allowed =
      (staff && (isSupport(actor) || actor.roles.includes('ADMIN'))) || actor.actorType === 'AGENT';
    if (!allowed) {
      throw new ForbiddenException('Customer lookup is limited to support, admin and agents.');
    }
    const q = query.q?.trim();
    if (actor.actorType === 'AGENT' && (!q || q.length < 3)) {
      throw new BadRequestException('q with at least 3 characters is required for agent lookup.');
    }

    const limit = query.limit ?? 25;
    const rows = await this.customers.findPage({
      ...(q ? { q } : {}),
      ...(query.verificationTier ? { verificationTier: query.verificationTier } : {}),
      ...(query.accountStatus ? { accountStatus: query.accountStatus } : {}),
      ...(query.cursor ? { after: decodeCursor(query.cursor) } : {}),
      take: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((customer) => ({
        customerId: customer.customerId,
        fullName: customer.fullName,
        phoneMasked: maskPhone(customer.phone),
        verificationTier: customer.verificationTier,
        accountStatus: customer.accountStatus,
      })),
      nextCursor:
        rows.length > limit && last ? encodeCursor(last.createdAt, last.customerId) : null,
    };
  }
}
