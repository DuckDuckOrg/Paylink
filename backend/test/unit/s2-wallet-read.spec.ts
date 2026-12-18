import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Wallet, WalletBalanceProjection } from '@prisma/client';
import { WalletService } from '../../apps/s2-account-ledger/src/account-ledger/wallet-service.service';
import { dec } from '../harness/test-decimal';
import { WalletRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet.repository';
import { WalletBalanceProjectionRepository } from '../../apps/s2-account-ledger/src/account-ledger/repositories/wallet-balance-projection.repository';
import {
  DerivedBalance,
  LedgerRepository,
  PostedTopUp,
  WalletLinePage,
  WalletLinesQuery,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/ledger.repository';
import { ActorContext } from '../../apps/s2-account-ledger/src/account-ledger/actor-context';
import { WalletHistoryQueryDto } from '../../apps/s2-account-ledger/src/account-ledger/dto/accounts-wallet.dto';

class FakeWallets extends WalletRepository {
  readonly rows = new Map<string, Wallet>();

  seed(owner: { customerId?: string; agentId?: string }): Wallet {
    const wallet = {
      walletId: randomUUID(),
      customerId: owner.customerId ?? null,
      agentId: owner.agentId ?? null,
      walletType: owner.agentId ? 'AGENT_FLOAT' : 'CUSTOMER_WALLET',
      currency: 'EGP',
      accountStatus: 'ACTIVE',
      createdAt: new Date(),
      rowVersion: 0,
    } as Wallet;
    this.rows.set(wallet.walletId, wallet);
    return wallet;
  }

  async save(wallet: Wallet) {
    this.rows.set(wallet.walletId, wallet);
    return wallet;
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async findByOwner(ownerId: string) {
    return [...this.rows.values()].filter(
      (wallet) => wallet.customerId === ownerId || wallet.agentId === ownerId,
    );
  }
  async findMany() {
    return [...this.rows.values()];
  }
  async findPage(query: Parameters<WalletRepository['findPage']>[0]) {
    return [...this.rows.values()]
      .filter((wallet) => !query.customerId || wallet.customerId === query.customerId)
      .filter((wallet) => !query.agentId || wallet.agentId === query.agentId)
      .filter((wallet) => !query.walletType || wallet.walletType === query.walletType)
      .filter((wallet) => !query.status || wallet.accountStatus === query.status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, query.take)
      .map((wallet) => ({
        ...wallet,
        customer: wallet.customerId
          ? { fullName: `Customer ${wallet.customerId.slice(0, 4)}` }
          : null,
        agent: wallet.agentId ? { businessName: `Agent ${wallet.agentId.slice(0, 4)}` } : null,
      }));
  }
  async create(data: Prisma.WalletCreateInput) {
    const wallet = { walletId: randomUUID(), ...data } as unknown as Wallet;
    this.rows.set(wallet.walletId, wallet);
    return wallet;
  }
}

class FakeProjections extends WalletBalanceProjectionRepository {
  readonly rows = new Map<string, WalletBalanceProjection>();

  seed(walletId: string, available = '1480.00', held = '250.00') {
    const projection = {
      walletId,
      availableEgp: dec(available),
      heldEgp: dec(held),
      sourcePosition: 91823n,
      rebuiltAt: new Date('2026-12-04T18:00:00Z'),
    } as WalletBalanceProjection;
    this.rows.set(walletId, projection);
    return projection;
  }

  async save(projection: WalletBalanceProjection) {
    this.rows.set(projection.walletId, projection);
  }
  async findByWallet(walletId: string) {
    return this.rows.get(walletId) ?? null;
  }
  async findById(walletId: string) {
    return this.rows.get(walletId) ?? null;
  }
  async findMany() {
    return [...this.rows.values()];
  }
  async create(data: Prisma.WalletBalanceProjectionCreateInput) {
    const walletId = data.wallet.connect?.walletId;
    if (!walletId) throw new Error('wallet relation missing');
    const projection = {
      walletId,
      availableEgp: data.availableEgp,
      heldEgp: data.heldEgp,
      sourcePosition: data.sourcePosition,
      rebuiltAt: data.rebuiltAt,
    } as WalletBalanceProjection;
    this.rows.set(walletId, projection);
    return projection;
  }
}

class FakeLedger extends LedgerRepository {
  readonly queries: WalletLinesQuery[] = [];
  balance: DerivedBalance = {
    availableEgp: '12.30',
    heldEgp: '1.00',
    sourcePosition: 7n,
    rebuiltAt: new Date('2026-12-05T10:00:00Z'),
  };
  page: WalletLinePage = { items: [], nextCursor: null };

  async findWalletAccount() {
    return null;
  }
  async ensureCardClearingAccount() {
    throw new Error('not used');
  }
  async postTopUp(): Promise<PostedTopUp> {
    throw new Error('not used');
  }
  async getBalances() {
    return this.balance;
  }
  async listWalletLines(query: WalletLinesQuery) {
    this.queries.push(query);
    return this.page;
  }
}

const customer = (actorId: string): ActorContext => ({
  actorId,
  actorType: 'CUSTOMER',
  roles: [],
});
const agent = (actorId: string): ActorContext => ({
  actorId,
  actorType: 'AGENT',
  roles: [],
});
const support = (): ActorContext => ({
  actorId: randomUUID(),
  actorType: 'STAFF',
  roles: ['SUPPORT'],
});

function build() {
  const wallets = new FakeWallets();
  const projections = new FakeProjections();
  const ledger = new FakeLedger();
  const service = new WalletService(wallets, projections, ledger);
  return { service, wallets, projections, ledger };
}

describe('S2-WALLET-03 - getWalletBalance', () => {
  it('S2-WALLET-03 - returns the projection as two-place decimal strings', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    h.projections.seed(wallet.walletId);

    const view = await h.service.getBalance(wallet.walletId, customer(wallet.customerId!));

    expect(view).toEqual({
      walletId: wallet.walletId,
      walletType: 'CUSTOMER_WALLET',
      currency: 'EGP',
      status: 'ACTIVE',
      availableEgp: '1480.00',
      heldEgp: '250.00',
      sourcePosition: '91823',
      rebuiltAt: '2026-12-04T18:00:00.000Z',
    });
  });

  it('S2-WALLET-03 - SUPPORT may read any wallet', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    h.projections.seed(wallet.walletId);
    await expect(h.service.getBalance(wallet.walletId, support())).resolves.toMatchObject({
      walletId: wallet.walletId,
    });
  });

  it('S2-WALLET-03 - an agent may read its own float wallet', async () => {
    const h = build();
    const agentId = randomUUID();
    const wallet = h.wallets.seed({ agentId });
    h.projections.seed(wallet.walletId);
    await expect(h.service.getBalance(wallet.walletId, agent(agentId))).resolves.toMatchObject({
      walletId: wallet.walletId,
    });
  });

  it('S2-WALLET-03 - another customer gets 403', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    h.projections.seed(wallet.walletId);
    await expect(
      h.service.getBalance(wallet.walletId, customer(randomUUID())),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S2-WALLET-03 - a missing wallet is 404', async () => {
    const h = build();
    await expect(h.service.getBalance(randomUUID(), customer(randomUUID()))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('S2-WALLET-03 - resolves own wallet when called with own actorId', async () => {
    const h = build();
    const ownerId = randomUUID();
    const wallet = h.wallets.seed({ customerId: ownerId });
    h.projections.seed(wallet.walletId, '100.00', '0.00');

    const view = await h.service.getBalance(ownerId, customer(ownerId));
    expect(view).toMatchObject({ walletId: wallet.walletId, availableEgp: '100.00' });
  });

  it('S2-WALLET-03 - a missing projection is rebuilt from the ledger and saved', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });

    const view = await h.service.getBalance(wallet.walletId, customer(wallet.customerId!));

    expect(view).toMatchObject({ availableEgp: '12.30', heldEgp: '1.00', sourcePosition: '7' });
    expect(h.projections.rows.get(wallet.walletId)?.availableEgp.toFixed(2)).toBe('12.30');
  });
});

describe('S2-WALLET-04 - getWalletHistory', () => {
  it('S2-WALLET-04 - forwards filters and maps the page', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    const occurredAt = new Date('2026-12-04T17:59:00Z');
    h.ledger.page = {
      items: [
        {
          ledgerLineId: randomUUID(),
          transactionType: 'HOLD',
          direction: 'DEBIT',
          effect: 'HOLD',
          amountEgp: '250.00',
          paymentRef: 'PL-2026-000123',
          occurredAt,
        },
      ],
      nextCursor: { occurredAt, lineId: randomUUID() },
    };
    const query = {
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-31T00:00:00Z',
      type: 'HOLD',
      limit: 10,
    } as WalletHistoryQueryDto;

    const page = await h.service.getHistory(wallet.walletId, query, customer(wallet.customerId!));

    expect(h.ledger.queries[0]).toMatchObject({
      walletId: wallet.walletId,
      type: 'HOLD',
      limit: 10,
    });
    expect(h.ledger.queries[0].from?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(h.ledger.queries[0].to?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(page.items[0]).toMatchObject({
      transactionType: 'HOLD',
      amountEgp: '250.00',
      paymentRef: 'PL-2026-000123',
      occurredAt: occurredAt.toISOString(),
    });
  });

  it('S2-WALLET-04 - a returned cursor is decoded on the next request', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    const occurredAt = new Date('2026-12-04T17:59:00Z');
    const lineId = randomUUID();
    h.ledger.page = { items: [], nextCursor: { occurredAt, lineId } };
    const query = { limit: 5 } as WalletHistoryQueryDto;

    const first = await h.service.getHistory(wallet.walletId, query, customer(wallet.customerId!));
    expect(first.nextCursor).toEqual(expect.any(String));

    await h.service.getHistory(
      wallet.walletId,
      { ...query, cursor: first.nextCursor! } as WalletHistoryQueryDto,
      customer(wallet.customerId!),
    );
    expect(h.ledger.queries[1].cursor).toEqual({ occurredAt, lineId });
  });

  it('S2-WALLET-04 - an invalid cursor is 400', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    await expect(
      h.service.getHistory(
        wallet.walletId,
        { limit: 5, cursor: 'not-a-cursor' } as WalletHistoryQueryDto,
        customer(wallet.customerId!),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S2-WALLET-04 - from after to is 400', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    await expect(
      h.service.getHistory(
        wallet.walletId,
        {
          limit: 5,
          from: '2026-12-31T00:00:00Z',
          to: '2026-12-01T00:00:00Z',
        } as WalletHistoryQueryDto,
        customer(wallet.customerId!),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('S2-WALLET-04 - another customer gets 403', async () => {
    const h = build();
    const wallet = h.wallets.seed({ customerId: randomUUID() });
    await expect(
      h.service.getHistory(
        wallet.walletId,
        { limit: 5 } as WalletHistoryQueryDto,
        customer(randomUUID()),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
