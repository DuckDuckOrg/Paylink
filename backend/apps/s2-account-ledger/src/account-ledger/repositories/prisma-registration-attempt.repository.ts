import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma, RegistrationAttempt, RegistrationAttemptStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  ClaimRegistrationAttemptInput,
  RegistrationAttemptClaim,
  RegistrationAttemptRepository,
} from '../ports/registration-attempt.repository';

@Injectable()
export class PrismaRegistrationAttemptRepository extends RegistrationAttemptRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  private client(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return (tx ?? this.prisma) as Prisma.TransactionClient;
  }

  async claim(
    input: ClaimRegistrationAttemptInput,
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttemptClaim> {
    const client = this.client(tx);
    const attemptId = randomUUID();
    const rows = await client.$queryRaw<RegistrationAttempt[]>`
      INSERT INTO "s2_account"."registration_attempt" (
        "attempt_id", "normalized_phone", "provisioning_key_ciphertext",
        "provisioning_key_version", "kid", "status", "s1_actor_id",
        "last_error_code", "created_at", "updated_at", "retention_until"
      ) VALUES (
        ${attemptId}::uuid, ${input.normalizedPhone}, ${input.provisioningKeyCiphertext},
        ${input.provisioningKeyVersion}, ${input.kid},
        ${'PENDING_S1'}::"s2_account"."RegistrationAttemptStatus",
        NULL, NULL, NOW(), NOW(), ${input.retentionUntil}
      )
      ON CONFLICT ("normalized_phone") DO NOTHING
      RETURNING
        "attempt_id" AS "attemptId",
        "normalized_phone" AS "normalizedPhone",
        "provisioning_key_ciphertext" AS "provisioningKeyCiphertext",
        "provisioning_key_version" AS "provisioningKeyVersion",
        "kid",
        "status",
        "s1_actor_id" AS "s1ActorId",
        "last_error_code" AS "lastErrorCode",
        "created_at" AS "createdAt",
        "updated_at" AS "updatedAt",
        "retention_until" AS "retentionUntil"
    `;

    if (rows[0]) return { attempt: rows[0], created: true };
    const existing = await client.registrationAttempt.findUnique({
      where: { normalizedPhone: input.normalizedPhone },
    });
    if (!existing) throw new Error('Registration attempt conflict returned no row');
    return { attempt: existing, created: false };
  }

  findByPhone(
    normalizedPhone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt | null> {
    return this.client(tx).registrationAttempt.findUnique({ where: { normalizedPhone } });
  }

  findById(attemptId: string, tx?: Prisma.TransactionClient): Promise<RegistrationAttempt | null> {
    return this.client(tx).registrationAttempt.findUnique({ where: { attemptId } });
  }

  async lockById(
    attemptId: string,
    tx: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt | null> {
    const rows = await tx.$queryRaw<Array<{ attempt_id: string }>>`
      SELECT "attempt_id" FROM "s2_account"."registration_attempt"
      WHERE "attempt_id" = ${attemptId}::uuid FOR UPDATE
    `;
    if (!rows[0]) return null;
    return tx.registrationAttempt.findUnique({ where: { attemptId } });
  }

  markStatus(
    attemptId: string,
    status: RegistrationAttemptStatus,
    data: { s1ActorId?: string; lastErrorCode?: string | null } = {},
    tx?: Prisma.TransactionClient,
  ): Promise<RegistrationAttempt> {
    return this.client(tx).registrationAttempt.update({
      where: { attemptId },
      data: { status, ...data },
    });
  }
}
