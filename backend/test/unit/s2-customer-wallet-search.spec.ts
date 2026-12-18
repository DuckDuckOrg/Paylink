import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Customer, Prisma, Wallet } from '@prisma/client';
import {
  CustomerPageQuery,
  CustomerRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/repositories/customer.repository';
import {
  WalletListRow,
  WalletPageQuery,
  WalletRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet.repository';
import { WalletBalanceProjectionRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet-balance-projection.repository';
import { LedgerRepository } from '../../apps/s2-account-ledger/src/account-ledger/ports/ledger.repository';
import { CustomerService } from '../../apps/s2-account-ledger/src/account-ledger/customer-service.service';
import { WalletService } from '../../apps/s2-account-ledger/src/account-ledger/wallet-service.service';
import type { UpgradeTierService } from '../../apps/s2-account-ledger/src/account-ledger/upgrade-tier.service';
import { ActorContext } from '../../apps/s2-account-ledger/src/account-ledger/actor-context';
import {
  ListWalletsQueryDto,
  SearchCustomersQueryDto,
} from '../../apps/s2-account-ledger/src/account-ledger/dto/accounts-wallet.dto';

class FakeCustomers extends CustomerRepository {
  readonly rows: Customer[] = [];

  seed(index: number, overrides: Partial<Customer> = {}): Customer {
    const customer = {
      customerId: randomUUID(),
      phone: `0101234${String(index).padStart(4, '0')}`,
      fullName: `Customer ${index}`,
      nationalIdHash: 'a'.repeat(64),
      verificationTier: 'BASIC',
      accountStatus: 'ACTIVE',
      createdAt: new Date(2026, 0, index + 1),
      updatedAt: new Date(2026, 0, index + 1),
      rowVersion: 0,
      ...overrides,
    } as Customer;
    this.rows.push(customer);
    return customer;
  }

  async save(customer: Customer) {
    return customer;
  }
  async findById(id: string) {
    return this.rows.find((row) => row.customerId === id) ?? null;
  }
  async findByPhone(phone: string) {
    return this.rows.find((row) => row.phone === phone) ?? null;
  }
  async findMany() {
    return this.rows;
  }
  async findPage(query: CustomerPageQuery) {
    return this.rows
      .filter((row) => !query.verificationTier || row.verificationTier === query.verificationTier)
      .filter((row) => !query.accountStatus || row.accountStatus === query.accountStatus)
      .filter(
        (row) =>
          !query.q ||
          row.phone.startsWith(query.q) ||
          row.fullName.toLowerCase().includes(query.q.toLowerCase()),
      )
      .filter(
        (row) =>
          !query.after ||
          row.createdAt < query.after.createdAt ||
          (row.createdAt.getTime() === query.after.createdAt.getTime() &&
            row.customerId < query.after.customerId),
      )
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() || b.customerId.localeCompare(a.customerId),
      )
      .slice(0, query.take);
  }
  async create(data: Prisma.CustomerCreateInput) {
    return data as unknown as Customer;
  }
}

class FakeWallets extends WalletRepository {
  readonly rows: WalletListRow[] = [];

  seed(owner: { customerId?: string; agentId?: string }): WalletListRow {
    const wallet = {
      walletId: randomUUID(),
      customerId: owner.customerId ?? null,
      agentId: owner.agentId ?? null,
      walletType: owner.agentId ? 'AGENT_FLOAT' : 'CUSTOMER_WALLET',
      currency: 'EGP',
      accountStatus: 'ACTIVE',
      createdAt: new Date(),
      rowVersion: 0,
      customer: owner.customerId ? { fullName: 'Nour Adel' } : null,
      agent: owner.agentId ? { businessName: 'Cairo Agent' } : null,
    } as WalletListRow;
    this.rows.push(wallet);
    return wallet;
  }

  async save(wallet: Wallet) {
    return wallet;
  }
  async findById(id: string) {
    return this.rows.find((row) => row.walletId === id) ?? null;
  }
  async findByOwner(ownerId: string) {
    return this.rows.filter(
      (row) => row.customerId === ownerId || row.agentId === ownerId,
    ) as unknown as Wallet[];
  }
  async findMany() {
    return this.rows as unknown as Wallet[];
  }
  async findPage(query: WalletPageQuery) {
    return this.rows
      .filter((row) => !query.customerId || row.customerId === query.customerId)
      .filter((row) => !query.agentId || row.agentId === query.agentId)
      .filter((row) => !query.walletType || row.walletType === query.walletType)
      .filter((row) => !query.status || row.accountStatus === query.status)
      .slice(0, query.take);
  }
  async create(data: Prisma.WalletCreateInput) {
    return data as unknown as Wallet;
  }
}

const support = (): ActorContext => ({
  actorId: randomUUID(),
  actorType: 'STAFF',
  roles: ['SUPPORT'],
});
const admin = (): ActorContext => ({
  actorId: randomUUID(),
  actorType: 'STAFF',
  roles: ['ADMIN'],
});
const agent = (): ActorContext => ({ actorId: randomUUID(), actorType: 'AGENT', roles: [] });
const customer = (): ActorContext => ({
  actorId: randomUUID(),
  actorType: 'CUSTOMER',
  roles: [],
});

function build() {
  const customers = new FakeCustomers();
  const wallets = new FakeWallets();
  const customerService = new CustomerService({} as UpgradeTierService, customers);
  const walletService = new WalletService(
    wallets,
    {} as WalletBalanceProjectionRepository,
    {} as LedgerRepository,
  );
  return { customers, wallets, customerService, walletService };
}

describe('S2-WALLET-08 - searchCustomers', () => {
  it('returns masked phones and never the national id hash', async () => {
    const { customers, customerService } = build();
    customers.seed(1, { phone: '01012345678', fullName: 'Nour Adel' });

    const page = (await customerService.search(
      Object.assign(new SearchCustomersQueryDto(), {}),
      support(),
    )) as { items: Array<Record<string, unknown>> };

    expect(page.items[0]).toEqual({
      customerId: customers.rows[0]!.customerId,
      fullName: 'Nour Adel',
      phoneMasked: '010****5678',
      verificationTier: 'BASIC',
      accountStatus: 'ACTIVE',
    });
    expect(page.items[0]).not.toHaveProperty('nationalIdHash');
    expect(page.items[0]).not.toHaveProperty('phone');
  });

  it('pages with an opaque cursor without repeating a row', async () => {
    const { customers, customerService } = build();
    customers.seed(1);
    customers.seed(2);
    const first = (await customerService.search(
      Object.assign(new SearchCustomersQueryDto(), { limit: 1 }),
      support(),
    )) as { items: Array<{ customerId: string }>; nextCursor: string | null };

    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();

    const second = (await customerService.search(
      Object.assign(new SearchCustomersQueryDto(), { limit: 1, cursor: first.nextCursor! }),
      support(),
    )) as { items: Array<{ customerId: string }> };

    expect(second.items).toHaveLength(1);
    expect(second.items[0]!.customerId).not.toBe(first.items[0]!.customerId);
  });

  it('rejects an invalid cursor', async () => {
    const { customerService } = build();

    await expect(
      customerService.search(
        Object.assign(new SearchCustomersQueryDto(), { cursor: 'not-a-cursor' }),
        support(),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires at least 3 characters for an agent', async () => {
    const { customerService } = build();

    await expect(
      customerService.search(Object.assign(new SearchCustomersQueryDto(), { q: '01' }), agent()),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets an agent search with 3 characters', async () => {
    const { customers, customerService } = build();
    customers.seed(1, { phone: '01012345678' });

    const page = (await customerService.search(
      Object.assign(new SearchCustomersQueryDto(), { q: '010' }),
      agent(),
    )) as { items: unknown[] };

    expect(page.items).toHaveLength(1);
  });

  it('forbids a customer', async () => {
    const { customerService } = build();

    await expect(
      customerService.search(Object.assign(new SearchCustomersQueryDto(), {}), customer()),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('S2-WALLET-09 - listWallets', () => {
  it('returns owner labels for support', async () => {
    const { wallets, walletService } = build();
    wallets.seed({ customerId: randomUUID() });

    const page = (await walletService.listWallets(
      Object.assign(new ListWalletsQueryDto(), {}),
      support(),
    )) as { items: Array<Record<string, unknown>> };

    expect(page.items[0]).toMatchObject({
      walletType: 'CUSTOMER_WALLET',
      ownerLabel: 'Nour Adel',
      currency: 'EGP',
      status: 'ACTIVE',
    });
  });

  it('requires customerId for an agent and forces customer wallets', async () => {
    const { wallets, walletService } = build();
    wallets.seed({ agentId: randomUUID() });
    const customerId = randomUUID();
    wallets.seed({ customerId });

    await expect(
      walletService.listWallets(Object.assign(new ListWalletsQueryDto(), {}), agent()),
    ).rejects.toBeInstanceOf(BadRequestException);

    const page = (await walletService.listWallets(
      Object.assign(new ListWalletsQueryDto(), { customerId, walletType: 'AGENT_FLOAT' }),
      agent(),
    )) as { items: Array<Record<string, unknown>> };

    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.walletType).toBe('CUSTOMER_WALLET');
  });

  it('lets an admin filter by agent float', async () => {
    const { wallets, walletService } = build();
    wallets.seed({ agentId: randomUUID() });

    const page = (await walletService.listWallets(
      Object.assign(new ListWalletsQueryDto(), { walletType: 'AGENT_FLOAT' }),
      admin(),
    )) as { items: Array<Record<string, unknown>> };

    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.ownerLabel).toBe('Cairo Agent');
  });

  it('forbids a customer', async () => {
    const { walletService } = build();

    await expect(
      walletService.listWallets(Object.assign(new ListWalletsQueryDto(), {}), customer()),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
