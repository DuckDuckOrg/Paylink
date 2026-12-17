import type { Prisma, RegistrationAttempt, RegistrationAttemptStatus } from '@prisma/client';

export interface ClaimRegistrationAttemptInput {
  normalizedPhone: string;
  provisioningKeyCiphertext: string;
  provisioningKeyVersion: string;
  kid: string;
  retentionUntil: Date;
}

export interface RegistrationAttemptClaim {
  attempt: RegistrationAttempt;
  created: boolean;
}

/** Repository port. The Prisma implementation lives in repositories/. */
export abstract class RegistrationAttemptRepository {
  abstract claim(
    input: ClaimRegistrationAttemptInput,
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttemptClaim>;
  abstract findByPhone(
    normalizedPhone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt | null>;
  abstract findById(
    attemptId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt | null>;
  abstract lockById(
    attemptId: string,
    tx: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt | null>;
  abstract markStatus(
    attemptId: string,
    status: RegistrationAttemptStatus,
    data?: { s1ActorId?: string; lastErrorCode?: string | null },
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt>;
}
