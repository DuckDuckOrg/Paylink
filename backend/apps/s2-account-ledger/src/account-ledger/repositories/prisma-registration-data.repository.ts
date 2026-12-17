import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, type Customer } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateRegistrationInput,
  RegistrationDataRepository,
} from '../ports/registration-data.port';

@Injectable()
export class PrismaRegistrationDataRepository extends RegistrationDataRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  private client(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return (tx ?? this.prisma) as Prisma.TransactionClient;
  }

  findCustomerByPhone(phone: string, tx?: Prisma.TransactionClient): Promise<Customer | null> {
    return this.client(tx).customer.findUnique({ where: { phone } });
  }

  findCustomerById(customerId: string, tx?: Prisma.TransactionClient): Promise<Customer | null> {
    return this.client(tx).customer.findUnique({ where: { customerId } });
  }

  async lockCustomer(customerId: string, tx: Prisma.TransactionClient): Promise<Customer | null> {
    const rows = await tx.$queryRaw<Array<{ customer_id: string }>>`
      SELECT "customer_id" FROM "s2_account"."customer"
      WHERE "customer_id" = ${customerId}::uuid FOR UPDATE
    `;
    if (!rows[0]) return null;
    return tx.customer.findUnique({ where: { customerId } });
  }

  async createRegistration(
    input: CreateRegistrationInput,
    tx: Prisma.TransactionClient,
  ): Promise<Customer> {
    const customer = await tx.customer.create({
      data: {
        customerId: input.actorId,
        phone: input.phone,
        fullName: input.fullName,
        nationalIdHash: input.nationalIdHash,
        verificationTier: 'BASIC',
        accountStatus: 'ACTIVE',
      },
    });

    await tx.wallet.create({
      data: {
        walletId: input.walletId,
        customerId: input.actorId,
        walletType: 'CUSTOMER_WALLET',
        currency: 'EGP',
        accountStatus: 'ACTIVE',
      },
    });

    await tx.ledgerAccount.create({
      data: {
        ledgerAccountId: randomUUID(),
        accountCode: `WL-${input.walletId.replace(/-/g, '')}`,
        accountType: 'CUSTOMER_WALLET',
        walletId: input.walletId,
        currency: 'EGP',
        accountStatus: 'ACTIVE',
      },
    });

    await tx.walletBalanceProjection.create({
      data: {
        walletId: input.walletId,
        availableEgp: new Prisma.Decimal('0.00'),
        heldEgp: new Prisma.Decimal('0.00'),
        sourcePosition: 0n,
        rebuiltAt: input.occurredAt,
      },
    });

    return customer;
  }

  async markEvidenceUsed(
    evidenceHash: string,
    customerId: string,
    auditId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.verificationEvidenceUse.create({
      data: { evidenceHash, customerId, auditId, usedAt: new Date() },
    });
  }

  upgradeCustomer(customerId: string, tx: Prisma.TransactionClient): Promise<Customer> {
    return tx.customer.update({
      where: { customerId },
      data: { verificationTier: 'VERIFIED', rowVersion: { increment: 1 } },
    });
  }
}
