import type { Customer, Prisma } from '@prisma/client';

export interface CreateRegistrationInput {
  actorId: string;
  phone: string;
  fullName: string;
  nationalIdHash: string;
  walletId: string;
  occurredAt: Date;
}

/** S2-owned writes for registration and tier upgrade. */
export abstract class RegistrationDataRepository {
  abstract findCustomerByPhone(
    phone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Customer | null>;
  abstract findCustomerById(
    customerId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Customer | null>;
  abstract lockCustomer(customerId: string, tx: Prisma.TransactionClient): Promise<Customer | null>;
  abstract createRegistration(
    input: CreateRegistrationInput,
    tx: Prisma.TransactionClient,
  ): Promise<Customer>;
  abstract markEvidenceUsed(
    evidenceHash: string,
    customerId: string,
    auditId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void>;
  abstract upgradeCustomer(customerId: string, tx: Prisma.TransactionClient): Promise<Customer>;
}
