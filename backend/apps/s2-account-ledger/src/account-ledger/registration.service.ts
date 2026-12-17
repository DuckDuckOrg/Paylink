import { randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { RegistrationAttempt } from '@prisma/client';
import { RegisterCustomerRequestDto } from './dto/accounts-wallet.dto';
import {
  IdentityProvisioningPort,
  ProvisionIdentityResult,
} from './ports/identity-provisioning.port';
import { RegistrationAttemptRepository } from './ports/registration-attempt.repository';
import { RegistrationDataRepository } from './ports/registration-data.port';
import { RegistrationUnitOfWork } from './ports/registration-unit-of-work.port';
import { S2AuditRepository } from './ports/registration-audit.repository';
import { S2OutboxEventRepository } from './ports/outbox-event.repository';
import { RegistrationKeyService } from './registration-key.service';
import { RegistrationKeyCryptoService } from './registration-key-crypto.service';
import {
  IdentityProvisioningConflictError,
  IdentityProvisioningRejectedError,
} from './registration-provisioning.problem';

function retentionUntil(now: Date): Date {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}

/**
 * S1-first registration saga (Option B).
 *
 *   PENDING_S1  --S1 CREATED/REPLAYED + Tx R2--> S2_COMMITTED
 *   PENDING_S1  --definitive S1 rejection-----> FAILED_FINAL
 *   PENDING_S1  --timeout/ambiguous outcome---> PENDING_S1 (retry same payload)
 *
 * No S1_CONFIRMED state is persisted. After S1 confirms, a retry replays the
 * original stored provisioning key; S1 returns the same actor id and Tx R2
 * completes from persisted state.
 */
@Injectable()
export class RegistrationService {
  constructor(
    private readonly uow: RegistrationUnitOfWork,
    private readonly attempts: RegistrationAttemptRepository,
    private readonly data: RegistrationDataRepository,
    private readonly identity: IdentityProvisioningPort,
    private readonly keyService: RegistrationKeyService,
    private readonly keyCrypto: RegistrationKeyCryptoService,
    private readonly audit: S2AuditRepository,
    private readonly outbox: S2OutboxEventRepository,
  ) {}

  async register(body: RegisterCustomerRequestDto): Promise<unknown> {
    const now = new Date();
    const phone = body.phone.trim();

    let attempt = await this.attempts.findByPhone(phone);
    if (!attempt) {
      const existingCustomer = await this.data.findCustomerByPhone(phone);
      if (existingCustomer) {
        throw new ConflictException('Customer phone already registered');
      }

      const derived = this.keyService.derive(phone, body.fullName, body.password);
      const ciphertext = this.keyCrypto.encrypt(derived.provisioningKey);

      // Tx R1: conflict-safe claim by normalized phone. A request that loses
      // this race uses the winner's stored ciphertext, never its own key.
      attempt = (
        await this.uow.run((tx) =>
          this.attempts.claim(
            {
              normalizedPhone: phone,
              provisioningKeyCiphertext: ciphertext,
              provisioningKeyVersion: derived.provisioningKeyVersion,
              kid: derived.kid,
              retentionUntil: retentionUntil(now),
            },
            tx,
          ),
        )
      ).attempt;
    }

    if (attempt.status === 'FAILED_FINAL') {
      throw new ConflictException('Registration attempt previously failed; contact support');
    }

    // The stored ciphertext is the only source of the key: retries never
    // regenerate it from the currently active HMAC secret.
    const provisioningKey = this.keyCrypto.decrypt(attempt.provisioningKeyCiphertext);

    if (attempt.status === 'S2_COMMITTED' && attempt.s1ActorId) {
      await this.replayCommitted(attempt, provisioningKey, body, phone);
      const customer = await this.data.findCustomerById(attempt.s1ActorId);
      if (!customer) {
        throw new ConflictException('Registration already committed to an unknown customer');
      }
      return this.toView(customer);
    }

    let provisioned: ProvisionIdentityResult;
    try {
      provisioned = await this.identity.provision(
        this.provisionCommand(attempt, provisioningKey, body, phone),
      );
    } catch (err) {
      if (this.isConflict(err)) {
        throw new ConflictException('Registration conflicts with an existing identity');
      }
      if (err instanceof IdentityProvisioningRejectedError) {
        // Definitive no-provision: the same request can never succeed.
        await this.attempts.markStatus(attempt.attemptId, 'FAILED_FINAL', {
          lastErrorCode: err.code,
        });
        throw new UnprocessableEntityException('Identity provisioning was rejected');
      }
      // Unknown outcome: no S2 commit, attempt stays PENDING_S1 for a retry.
      throw new BadGatewayException(
        'Identity provisioning outcome unknown; retry the same request',
      );
    }

    const actorId = provisioned.actorId;

    try {
      // Tx R2: S2-local commit of customer, wallet, ledger account, projection,
      // audit, outbox and the attempt status.
      return await this.uow.run(async (tx) => {
        const locked = await this.attempts.lockById(attempt.attemptId, tx);
        if (!locked) {
          throw new ConflictException('Registration attempt disappeared');
        }
        if (locked.status === 'FAILED_FINAL') {
          throw new ConflictException('Registration attempt previously failed; contact support');
        }
        if (locked.status === 'S2_COMMITTED' && locked.s1ActorId) {
          const committed = await this.data.findCustomerById(locked.s1ActorId, tx);
          if (!committed) {
            throw new ConflictException('Registration already committed to an unknown customer');
          }
          return this.toView(committed);
        }

        const walletId = randomUUID();
        const customer = await this.data.createRegistration(
          {
            actorId,
            phone,
            fullName: body.fullName,
            nationalIdHash: this.keyService.hashNationalId(body.nationalId),
            walletId,
            occurredAt: now,
          },
          tx,
        );

        const auditRecord = await this.audit.append(
          {
            actorType: 'CUSTOMER',
            actorId,
            actorLabel: 'customer:self-register',
            action: 'CUSTOMER_REGISTERED',
            entityType: 'CUSTOMER',
            entityId: actorId,
            reason: 'self registration',
            occurredAt: now,
          },
          tx,
        );

        await this.outbox.append(
          {
            eventType: 'CustomerRegistered',
            aggregateType: 'Customer',
            aggregateId: actorId,
            payload: {
              customerId: actorId,
              walletId,
              verificationTier: 'BASIC',
              auditId: auditRecord.auditId,
              occurredAt: now.toISOString(),
            },
            occurredAt: now,
          },
          tx,
        );

        await this.attempts.markStatus(
          attempt.attemptId,
          'S2_COMMITTED',
          { s1ActorId: actorId, lastErrorCode: null },
          tx,
        );

        return this.toView(customer);
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        // A concurrent request won the natural-key race; return its committed row.
        const existing = await this.data.findCustomerByPhone(phone);
        if (existing && existing.customerId === actorId) {
          await this.attempts.markStatus(attempt.attemptId, 'S2_COMMITTED', {
            s1ActorId: existing.customerId,
            lastErrorCode: null,
          });
          return this.toView(existing);
        }
        throw new ConflictException('Customer already registered');
      }
      throw err;
    }
  }

  /** Proves the caller knows the original payload before revealing a committed row. */
  private async replayCommitted(
    attempt: RegistrationAttempt,
    provisioningKey: string,
    body: RegisterCustomerRequestDto,
    phone: string,
  ): Promise<void> {
    let replayed: ProvisionIdentityResult;
    try {
      replayed = await this.identity.provision(
        this.provisionCommand(attempt, provisioningKey, body, phone),
      );
    } catch (err) {
      if (this.isConflict(err)) {
        throw new ConflictException('Registration conflicts with an existing identity');
      }
      throw new BadGatewayException(
        'Identity provisioning outcome unknown; retry the same request',
      );
    }
    if (replayed.actorId !== attempt.s1ActorId) {
      throw new ConflictException('Registration conflicts with an existing identity');
    }
  }

  private provisionCommand(
    attempt: RegistrationAttempt,
    provisioningKey: string,
    body: RegisterCustomerRequestDto,
    phone: string,
  ) {
    return {
      provisioningKey,
      provisioningKeyVersion: attempt.provisioningKeyVersion,
      kid: attempt.kid,
      phone,
      password: body.password,
      fullName: body.fullName,
      requestedActorType: 'CUSTOMER' as const,
    };
  }

  private isConflict(err: unknown): boolean {
    return (
      err instanceof IdentityProvisioningConflictError ||
      (err as { code?: string })?.code === 'IDEMPOTENCY_KEY_REUSED'
    );
  }

  private toView(customer: {
    customerId: string;
    phone: string;
    fullName: string;
    verificationTier: string;
    accountStatus: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      customerId: customer.customerId,
      phone: customer.phone,
      fullName: customer.fullName,
      verificationTier: customer.verificationTier,
      accountStatus: customer.accountStatus,
      createdAt: customer.createdAt.toISOString(),
      updatedAt: customer.updatedAt.toISOString(),
    };
  }
}
