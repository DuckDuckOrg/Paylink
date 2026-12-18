import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Wallet } from '@prisma/client';
import { isUUID } from 'class-validator';
import { WalletRepository } from './repositories/wallet.repository';
import { WalletBalanceProjectionRepository } from './repositories/wallet-balance-projection.repository';
import { LedgerRepository, WalletLinesCursor } from './ports/ledger.repository';
import { ActorContext, isSupport } from './actor-context';
import { ListWalletsQueryDto, WalletHistoryQueryDto } from './dto/accounts-wallet.dto';

interface CursorPayload {
  t: string;
  id: string;
}

function encodeCursor(cursor: WalletLinesCursor): string {
  const payload: CursorPayload = { t: cursor.occurredAt.toISOString(), id: cursor.lineId };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(value: string): WalletLinesCursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as CursorPayload;
    const occurredAt = new Date(parsed.t);
    if (Number.isNaN(occurredAt.getTime()) || !isUUID(parsed.id)) throw new Error();
    return { occurredAt, lineId: parsed.id };
  } catch {
    throw new BadRequestException('cursor is invalid');
  }
}

interface WalletListCursor {
  s: string;
  t: string;
  id: string;
}

const WALLET_CURSOR_SCOPE = 'wallets.list';

function encodeWalletCursor(createdAt: Date, walletId: string): string {
  const payload: WalletListCursor = {
    s: WALLET_CURSOR_SCOPE,
    t: createdAt.toISOString(),
    id: walletId,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeWalletCursor(value: string): { createdAt: Date; walletId: string } {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Partial<WalletListCursor>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.s !== WALLET_CURSOR_SCOPE ||
      typeof parsed.t !== 'string' ||
      typeof parsed.id !== 'string' ||
      !isUUID(parsed.id)
    ) {
      throw new Error('invalid cursor');
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime())) throw new Error('invalid cursor');
    return { createdAt, walletId: parsed.id };
  } catch {
    throw new BadRequestException('cursor is invalid');
  }
}

@Injectable()
export class WalletService {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly projections: WalletBalanceProjectionRepository,
    private readonly ledger: LedgerRepository,
  ) {}

  async getBalance(walletId: string, actor: ActorContext) {
    const wallet = await this.resolveWallet(walletId, actor);
    if (!wallet) throw new NotFoundException('Wallet not found');
    this.authorize(wallet, actor);

    let projection = await this.projections.findByWallet(wallet.walletId);
    if (!projection) {
      // The projection is a cache; ledger lines are authoritative. Two
      // concurrent reads can rebuild at once, so a unique loss re-reads.
      const derived = await this.ledger.getBalances(wallet.walletId);
      try {
        projection = await this.projections.create({
          wallet: { connect: { walletId: wallet.walletId } },
          availableEgp: new Prisma.Decimal(derived.availableEgp),
          heldEgp: new Prisma.Decimal(derived.heldEgp),
          sourcePosition: derived.sourcePosition,
          rebuiltAt: derived.rebuiltAt,
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
          throw error;
        }
        projection = await this.projections.findByWallet(wallet.walletId);
        if (!projection) throw error;
      }
    }

    return {
      walletId: wallet.walletId,
      walletType: wallet.walletType,
      currency: wallet.currency,
      status: wallet.accountStatus,
      availableEgp: projection.availableEgp.toFixed(2),
      heldEgp: projection.heldEgp.toFixed(2),
      sourcePosition: projection.sourcePosition.toString(),
      rebuiltAt: projection.rebuiltAt.toISOString(),
    };
  }

  async getHistory(walletId: string, query: WalletHistoryQueryDto, actor: ActorContext) {
    const wallet = await this.resolveWallet(walletId, actor);
    if (!wallet) throw new NotFoundException('Wallet not found');
    this.authorize(wallet, actor);

    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException('from must be before to');
    }

    const page = await this.ledger.listWalletLines({
      walletId: wallet.walletId,
      from,
      to,
      type: query.type,
      limit: query.limit,
      cursor: query.cursor ? decodeCursor(query.cursor) : undefined,
    });

    return {
      items: page.items.map((line) => ({
        ledgerLineId: line.ledgerLineId,
        transactionType: line.transactionType,
        direction: line.direction,
        effect: line.effect,
        amountEgp: line.amountEgp,
        paymentRef: line.paymentRef,
        occurredAt: line.occurredAt.toISOString(),
      })),
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
    };
  }

  async listWallets(query: ListWalletsQueryDto, actor: ActorContext) {
    const staff = actor.actorType === 'STAFF';
    const allowed =
      (staff && (isSupport(actor) || actor.roles.includes('ADMIN'))) || actor.actorType === 'AGENT';
    if (!allowed) {
      throw new ForbiddenException('Wallet lookup is limited to support, admin and agents.');
    }
    const agentLookup = actor.actorType === 'AGENT';
    if (agentLookup && !query.customerId) {
      throw new BadRequestException('customerId is required for agent wallet lookup.');
    }

    const limit = query.limit ?? 25;
    const rows = await this.wallets.findPage({
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.agentId ? { agentId: query.agentId } : {}),
      // An agent sees customer wallets only, never another agent's float.
      walletType: agentLookup ? 'CUSTOMER_WALLET' : query.walletType,
      ...(query.status ? { status: query.status } : {}),
      ...(query.cursor ? { after: decodeWalletCursor(query.cursor) } : {}),
      take: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((wallet) => ({
        walletId: wallet.walletId,
        walletType: wallet.walletType,
        currency: wallet.currency,
        status: wallet.accountStatus,
        customerId: wallet.customerId,
        agentId: wallet.agentId,
        ownerLabel:
          wallet.customer?.fullName ??
          wallet.agent?.businessName ??
          (wallet.walletType === 'AGENT_FLOAT' ? 'Agent float' : 'Customer wallet'),
      })),
      nextCursor:
        rows.length > limit && last ? encodeWalletCursor(last.createdAt, last.walletId) : null,
    };
  }

  private async resolveWallet(idOrOwner: string, actor: ActorContext): Promise<Wallet | null> {
    const direct = await this.wallets.findById(idOrOwner);
    if (direct) return direct;
    const canLookupByOwner =
      isSupport(actor) ||
      (idOrOwner === actor.actorId &&
        (actor.actorType === 'CUSTOMER' || actor.actorType === 'AGENT'));
    if (!canLookupByOwner) return null;
    const owned = await this.wallets.findByOwner(idOrOwner);
    return owned[0] ?? null;
  }

  private authorize(wallet: Wallet, actor: ActorContext): void {
    if (isSupport(actor)) return;
    if (actor.actorType === 'CUSTOMER' && wallet.customerId === actor.actorId) return;
    if (actor.actorType === 'AGENT' && wallet.agentId === actor.actorId) return;
    throw new ForbiddenException('Wallet does not belong to the caller');
  }
}
