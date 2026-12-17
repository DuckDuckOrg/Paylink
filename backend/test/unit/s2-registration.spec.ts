import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Customer, Prisma, RegistrationAttempt } from '@prisma/client';
import { RegistrationService } from '../../apps/s2-account-ledger/src/account-ledger/registration.service';
import { UpgradeTierService } from '../../apps/s2-account-ledger/src/account-ledger/upgrade-tier.service';
import { RegistrationKeyService } from '../../apps/s2-account-ledger/src/account-ledger/registration-key.service';
import { RegistrationKeyCryptoService } from '../../apps/s2-account-ledger/src/account-ledger/registration-key-crypto.service';
import {
  IdentityProvisioningPort,
  ProvisionIdentityCommand,
  ProvisionIdentityResult,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/identity-provisioning.port';
import {
  ClaimRegistrationAttemptInput,
  RegistrationAttemptRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-attempt.repository';
import {
  CreateRegistrationInput,
  RegistrationDataRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-data.port';
import { RegistrationUnitOfWork } from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-unit-of-work.port';
import {
  S2AuditRecordInput,
  S2AuditRepository,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/registration-audit.repository';
import {
  S2OutboxEventRepository,
  S2OutboxRecord,
} from '../../apps/s2-account-ledger/src/account-ledger/ports/outbox-event.repository';
import {
  IdentityProvisioningConflictError,
  IdentityProvisioningRejectedError,
  IdentityProvisioningUnavailableError,
} from '../../apps/s2-account-ledger/src/account-ledger/registration-provisioning.problem';

const TX = {} as Prisma.TransactionClient;
const HMAC_SECRET = 'registration-secret-0123456789abcdef';
const ENCRYPTION_SECRET = 'encryption-secret-0123456789abcdef';
const BODY = {
  phone: '01012345678',
  password: 'correct-horse-battery',
  fullName: 'Nour Adel',
  nationalId: '29001011234567',
};

/** Serializes transactions like a row lock and can fail one chosen transaction. */
class FakeUnitOfWork extends RegistrationUnitOfWork {
  failOnCall: number | null = null;
  calls = 0;
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      this.calls += 1;
      if (this.failOnCall === this.calls) {
        this.failOnCall = null;
        throw new Error('S2 transaction failed');
      }
      return work(TX);
    });
    this.tail = result.catch(() => undefined);
    return result as Promise<T>;
  }
}

class FakeAttempts extends RegistrationAttemptRepository {
  readonly rows = new Map<string, RegistrationAttempt>();

  async claim(input: ClaimRegistrationAttemptInput) {
    const existing = this.rows.get(input.normalizedPhone);
    if (existing) return { attempt: existing, created: false };
    const now = new Date();
    const attempt = {
      attemptId: randomUUID(),
      normalizedPhone: input.normalizedPhone,
      provisioningKeyCiphertext: input.provisioningKeyCiphertext,
      provisioningKeyVersion: input.provisioningKeyVersion,
      kid: input.kid,
      status: 'PENDING_S1',
      s1ActorId: null,
      lastErrorCode: null,
      createdAt: now,
      updatedAt: now,
      retentionUntil: input.retentionUntil,
    } as RegistrationAttempt;
    this.rows.set(input.normalizedPhone, attempt);
    return { attempt, created: true };
  }

  async findByPhone(normalizedPhone: string) {
    return this.rows.get(normalizedPhone) ?? null;
  }

  async findById(attemptId: string) {
    return [...this.rows.values()].find((row) => row.attemptId === attemptId) ?? null;
  }

  async lockById(attemptId: string) {
    return this.findById(attemptId);
  }

  async markStatus(
    attemptId: string,
    status: RegistrationAttempt['status'],
    data: { s1ActorId?: string; lastErrorCode?: string | null } = {},
  ) {
    const row = await this.findById(attemptId);
    if (!row) throw new Error('attempt missing');
    Object.assign(row, { status, ...data, updatedAt: new Date() });
    return row;
  }
}

class FakeData extends RegistrationDataRepository {
  customers = new Map<string, Customer>();
  readonly walletIds: string[] = [];
  readonly evidence = new Set<string>();
  readonly events: string[];

  constructor(events: string[]) {
    super();
    this.events = events;
  }

  async findCustomerByPhone(phone: string) {
    return [...this.customers.values()].find((row) => row.phone === phone) ?? null;
  }
  async findCustomerById(customerId: string) {
    return this.customers.get(customerId) ?? null;
  }
  async lockCustomer(customerId: string) {
    return this.customers.get(customerId) ?? null;
  }
  async createRegistration(input: CreateRegistrationInput) {
    if (await this.findCustomerByPhone(input.phone)) {
      throw Object.assign(new Error('unique constraint'), { code: 'P2002' });
    }
    this.events.push('s2-create');
    const customer = {
      customerId: input.actorId,
      phone: input.phone,
      fullName: input.fullName,
      nationalIdHash: input.nationalIdHash,
      verificationTier: 'BASIC',
      accountStatus: 'ACTIVE',
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
      rowVersion: 0,
    } as Customer;
    this.customers.set(customer.customerId, customer);
    this.walletIds.push(input.walletId);
    return customer;
  }
  async markEvidenceUsed(evidenceHash: string) {
    if (this.evidence.has(evidenceHash)) {
      throw Object.assign(new Error('unique constraint'), { code: 'P2002' });
    }
    this.evidence.add(evidenceHash);
  }
  async upgradeCustomer(customerId: string) {
    const customer = this.customers.get(customerId);
    if (!customer) throw new Error('customer missing');
    customer.verificationTier = 'VERIFIED';
    customer.rowVersion += 1;
    customer.updatedAt = new Date();
    return customer;
  }

  seed(tier: Customer['verificationTier'] = 'BASIC'): Customer {
    const now = new Date();
    const customer = {
      customerId: randomUUID(),
      phone: `010${Math.floor(Math.random() * 1e8)
        .toString()
        .padStart(8, '0')}`,
      fullName: 'Seeded Customer',
      nationalIdHash: 'a'.repeat(64),
      verificationTier: tier,
      accountStatus: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      rowVersion: 0,
    } as Customer;
    this.customers.set(customer.customerId, customer);
    return customer;
  }
}

class FakeAudit extends S2AuditRepository {
  readonly rows: S2AuditRecordInput[] = [];
  async append(input: S2AuditRecordInput) {
    this.rows.push(input);
    return { auditId: randomUUID(), ...input } as never;
  }
}

class FakeOutbox extends S2OutboxEventRepository {
  readonly rows: S2OutboxRecord[] = [];
  async append(input: S2OutboxRecord) {
    this.rows.push(input);
    return { eventId: randomUUID(), ...input } as never;
  }
}

class FakeIdentity extends IdentityProvisioningPort {
  readonly calls: ProvisionIdentityCommand[] = [];
  failNext = false;
  rejectNext = false;
  errorNext?: Error;
  private readonly byKey = new Map<string, { actorId: string; payload: string }>();
  private readonly byPhone = new Map<string, string>();
  readonly events: string[];

  constructor(events: string[]) {
    super();
    this.events = events;
  }

  async provision(cmd: ProvisionIdentityCommand): Promise<ProvisionIdentityResult> {
    this.calls.push(cmd);
    this.events.push('s1-provision');
    if (this.errorNext) {
      const error = this.errorNext;
      this.errorNext = undefined;
      throw error;
    }
    if (this.failNext) {
      this.failNext = false;
      throw new IdentityProvisioningUnavailableError();
    }
    if (this.rejectNext) {
      this.rejectNext = false;
      throw new IdentityProvisioningRejectedError();
    }

    const payload = JSON.stringify([cmd.fullName, cmd.password]);
    const knownPhoneKey = this.byPhone.get(cmd.phone);
    if (knownPhoneKey && knownPhoneKey !== cmd.provisioningKey) {
      throw new IdentityProvisioningConflictError();
    }
    const existing = this.byKey.get(cmd.provisioningKey);
    if (existing) {
      if (existing.payload !== payload) throw new IdentityProvisioningConflictError();
      return { actorId: existing.actorId, status: 'REPLAYED' };
    }
    const actorId = randomUUID();
    this.byKey.set(cmd.provisioningKey, { actorId, payload });
    this.byPhone.set(cmd.phone, cmd.provisioningKey);
    return { actorId, status: 'CREATED' };
  }
}

interface Parts {
  events: string[];
  attempts: FakeAttempts;
  data: FakeData;
  audit: FakeAudit;
  outbox: FakeOutbox;
  identity: FakeIdentity;
  crypto: RegistrationKeyCryptoService;
  key: RegistrationKeyService;
}

function parts(
  options: { hmacSecret?: string; encryptionSecrets?: string[]; shared?: Partial<Parts> } = {},
): Parts {
  const events = options.shared?.events ?? [];
  return {
    events,
    attempts: options.shared?.attempts ?? new FakeAttempts(),
    data: options.shared?.data ?? new FakeData(events),
    audit: options.shared?.audit ?? new FakeAudit(),
    outbox: options.shared?.outbox ?? new FakeOutbox(),
    identity: options.shared?.identity ?? new FakeIdentity(events),
    crypto:
      options.shared?.crypto ??
      new RegistrationKeyCryptoService(
        (options.encryptionSecrets ?? [ENCRYPTION_SECRET]).map(
          RegistrationKeyCryptoService.keyFromSecret,
        ),
      ),
    key:
      options.shared?.key ??
      new RegistrationKeyService('k1', Buffer.from(options.hmacSecret ?? HMAC_SECRET, 'utf8')),
  };
}

function services(p: Parts) {
  const uow = new FakeUnitOfWork();
  return {
    uow,
    registration: new RegistrationService(
      uow,
      p.attempts,
      p.data,
      p.identity,
      p.key,
      p.crypto,
      p.audit,
      p.outbox,
    ),
    upgrade: new UpgradeTierService(new FakeUnitOfWork(), p.data, p.audit, p.outbox),
  };
}

function build(options: Parameters<typeof parts>[0] = {}) {
  const p = parts(options);
  const s = services(p);
  return { ...p, ...s };
}

describe('S2-WALLET-01 - registerCustomer', () => {
  it('S2-WALLET-01 - creates the S1 identity before committing S2 records', async () => {
    const h = build();
    await h.registration.register(BODY);

    expect(h.events.indexOf('s1-provision')).toBeGreaterThanOrEqual(0);
    expect(h.events.indexOf('s1-provision')).toBeLessThan(h.events.indexOf('s2-create'));
  });

  it('S2-WALLET-01 - commits the S2 customer with the S1 actor id as customerId', async () => {
    const h = build();
    const view = (await h.registration.register(BODY)) as {
      customerId: string;
      verificationTier: string;
    };

    const actorId = [...h.data.customers.keys()][0];
    expect(view.customerId).toBe(actorId);
    expect(view.verificationTier).toBe('BASIC');
    expect(h.data.walletIds).toHaveLength(1);
    expect(h.attempts.rows.get(BODY.phone)).toMatchObject({
      status: 'S2_COMMITTED',
      s1ActorId: actorId,
    });
    expect(h.audit.rows.map((row) => row.action)).toEqual(['CUSTOMER_REGISTERED']);
    expect(h.outbox.rows.map((row) => row.eventType)).toEqual(['CustomerRegistered']);
  });

  it('S2-WALLET-01 - an unknown S1 outcome returns 502 and keeps the attempt PENDING_S1', async () => {
    const h = build();
    h.identity.failNext = true;

    await expect(h.registration.register(BODY)).rejects.toMatchObject({ status: 502 });
    expect(h.data.customers.size).toBe(0);
    expect(h.attempts.rows.get(BODY.phone)?.status).toBe('PENDING_S1');
    expect(h.attempts.rows.get(BODY.phone)?.status).not.toBe('FAILED_FINAL');
    expect(h.outbox.rows).toHaveLength(0);
  });

  it('S2-WALLET-01 - an ambiguous transport error is never FAILED_FINAL', async () => {
    const h = build();
    h.identity.errorNext = new Error('socket hang up');

    await expect(h.registration.register(BODY)).rejects.toMatchObject({ status: 502 });
    expect(h.attempts.rows.get(BODY.phone)?.status).toBe('PENDING_S1');
  });

  it('S2-WALLET-01 - recovers after an S2 transaction failure using the original provisioning key', async () => {
    const h = build();
    h.uow.failOnCall = 2;

    await expect(h.registration.register(BODY)).rejects.toThrow('S2 transaction failed');
    expect(h.data.customers.size).toBe(0);
    expect(h.attempts.rows.get(BODY.phone)?.status).toBe('PENDING_S1');
    const firstKey = h.identity.calls[0].provisioningKey;

    await h.registration.register(BODY);

    expect(h.identity.calls[1].provisioningKey).toBe(firstKey);
    expect(h.data.customers.size).toBe(1);
    expect(h.data.walletIds).toHaveLength(1);
    expect(h.audit.rows).toHaveLength(1);
    expect(h.outbox.rows).toHaveLength(1);
    expect(h.attempts.rows.get(BODY.phone)?.status).toBe('S2_COMMITTED');
  });

  it('S2-WALLET-01 - recovers after HMAC secret rotation without regenerating the key', async () => {
    const first = build({ hmacSecret: 'first-secret-0123456789abcdef' });
    const originalKey = first.key.derive(BODY.phone, BODY.fullName, BODY.password).provisioningKey;
    first.identity.failNext = true;
    await expect(first.registration.register(BODY)).rejects.toMatchObject({ status: 502 });

    const rotated = build({
      hmacSecret: 'second-secret-0123456789abcdef',
      shared: {
        events: first.events,
        attempts: first.attempts,
        data: first.data,
        audit: first.audit,
        outbox: first.outbox,
        identity: first.identity,
        crypto: first.crypto,
      },
    });
    const derive = jest.spyOn(rotated.key, 'derive');

    await rotated.registration.register(BODY);

    expect(derive).not.toHaveBeenCalled();
    expect(rotated.identity.calls[0].provisioningKey).toBe(originalKey);
    expect(rotated.attempts.rows.get(BODY.phone)?.status).toBe('S2_COMMITTED');
  });

  it('S2-WALLET-01 - recovers a PENDING_S1 attempt after an application restart', async () => {
    const first = build();
    first.uow.failOnCall = 2;
    await expect(first.registration.register(BODY)).rejects.toThrow('S2 transaction failed');

    const restarted = build({
      shared: {
        events: first.events,
        attempts: first.attempts,
        data: first.data,
        audit: first.audit,
        outbox: first.outbox,
        identity: first.identity,
        crypto: first.crypto,
      },
    });
    await restarted.registration.register(BODY);

    expect([...restarted.data.customers.values()]).toHaveLength(1);
    expect(restarted.identity.calls[1].provisioningKey).toBe(
      first.identity.calls[0].provisioningKey,
    );
    expect(restarted.attempts.rows.get(BODY.phone)?.status).toBe('S2_COMMITTED');
  });

  it('S2-WALLET-01 - concurrent same-phone requests create one identity and one S2 row', async () => {
    const h = build();
    const [a, b] = await Promise.all([
      h.registration.register(BODY),
      h.registration.register(BODY),
    ]);

    expect((a as { customerId: string }).customerId).toBe((b as { customerId: string }).customerId);
    expect(h.data.customers.size).toBe(1);
    expect(h.data.walletIds).toHaveLength(1);
    expect(h.audit.rows).toHaveLength(1);
    expect(h.outbox.rows).toHaveLength(1);
    expect(h.identity.calls).toHaveLength(2);
    expect(h.identity.calls[0].provisioningKey).toBe(h.identity.calls[1].provisioningKey);
  });

  it('S2-WALLET-01 - a different-payload retry reuses the stored key and returns the S1 conflict', async () => {
    const h = build();
    h.uow.failOnCall = 2;
    await expect(h.registration.register(BODY)).rejects.toThrow('S2 transaction failed');
    const storedKey = h.identity.calls[0].provisioningKey;

    await expect(
      h.registration.register({ ...BODY, password: 'another-password' }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(h.identity.calls[1].provisioningKey).toBe(storedKey);
    expect(h.data.customers.size).toBe(0);
    expect(h.attempts.rows.get(BODY.phone)?.status).toBe('PENDING_S1');

    // The original payload still recovers.
    await h.registration.register(BODY);
    expect(h.data.customers.size).toBe(1);
  });

  it('S2-WALLET-01 - a definitive S1 rejection becomes FAILED_FINAL', async () => {
    const h = build();
    h.identity.rejectNext = true;

    await expect(h.registration.register(BODY)).rejects.toMatchObject({ status: 422 });
    expect(h.attempts.rows.get(BODY.phone)?.status).toBe('FAILED_FINAL');

    await expect(h.registration.register(BODY)).rejects.toBeInstanceOf(ConflictException);
    expect(h.identity.calls).toHaveLength(1);
  });

  it('S2-WALLET-01 - a committed attempt replays without duplicate rows', async () => {
    const h = build();
    const first = (await h.registration.register(BODY)) as { customerId: string };
    const second = (await h.registration.register(BODY)) as { customerId: string };

    expect(second.customerId).toBe(first.customerId);
    expect(h.data.customers.size).toBe(1);
    expect(h.data.walletIds).toHaveLength(1);
    expect(h.audit.rows).toHaveLength(1);
    expect(h.outbox.rows).toHaveLength(1);
    expect(h.identity.calls).toHaveLength(2);
    expect(h.identity.calls[0].provisioningKey).toBe(h.identity.calls[1].provisioningKey);
  });

  it('S2-WALLET-01 - never persists the password, national ID, plaintext key or canonical payload', async () => {
    const h = build();
    await h.registration.register(BODY);
    const attempt = h.attempts.rows.get(BODY.phone)!;
    const provisioningKey = h.identity.calls[0].provisioningKey;
    const serializedAttempt = JSON.stringify(attempt);

    expect(serializedAttempt).not.toContain(BODY.password);
    expect(serializedAttempt).not.toContain(BODY.nationalId);
    expect(serializedAttempt).not.toContain(provisioningKey);
    expect(serializedAttempt).not.toContain('register-customer');
    expect(JSON.stringify(h.outbox.rows)).not.toContain(BODY.password);
    expect(JSON.stringify(h.audit.rows)).not.toContain(BODY.password);
    expect(JSON.stringify(h.outbox.rows)).not.toContain(provisioningKey);

    const customer = [...h.data.customers.values()][0];
    expect(customer.nationalIdHash).toHaveLength(64);
    expect(customer.nationalIdHash).not.toBe(BODY.nationalId);
    expect(h.crypto.decrypt(attempt.provisioningKeyCiphertext)).toBe(provisioningKey);
  });

  it('S2-WALLET-01 - AES-GCM encryption is randomized per operation', () => {
    const crypto = new RegistrationKeyCryptoService([
      RegistrationKeyCryptoService.keyFromSecret(ENCRYPTION_SECRET),
    ]);
    const first = crypto.encrypt('regk.v1.k1.payload');
    const second = crypto.encrypt('regk.v1.k1.payload');

    expect(first).not.toBe(second);
    expect(crypto.decrypt(first)).toBe('regk.v1.k1.payload');
    expect(crypto.decrypt(second)).toBe('regk.v1.k1.payload');
  });

  it('S2-WALLET-01 - decrypts with a retained encryption key after rotation', () => {
    const oldKey = RegistrationKeyCryptoService.keyFromSecret('old-encryption-secret-0123456789');
    const newKey = RegistrationKeyCryptoService.keyFromSecret('new-encryption-secret-0123456789');
    const ciphertext = new RegistrationKeyCryptoService([oldKey]).encrypt('stored-key');

    const rotated = new RegistrationKeyCryptoService([newKey, oldKey]);
    expect(rotated.decrypt(ciphertext)).toBe('stored-key');
    expect(rotated.encrypt('stored-key')).not.toBe(ciphertext);

    const withoutOldKey = new RegistrationKeyCryptoService([newKey]);
    expect(() => withoutOldKey.decrypt(ciphertext)).toThrow();
  });
});

describe('S2-WALLET-02 - upgradeTier', () => {
  it('S2-WALLET-02 - upgrades BASIC to VERIFIED with audit, evidence use and outbox', async () => {
    const h = build();
    const customer = h.data.seed('BASIC');
    const actorId = randomUUID();

    const view = (await h.upgrade.upgrade(customer.customerId, 'KYC-REF-2026-001', actorId)) as {
      verificationTier: string;
    };

    expect(view.verificationTier).toBe('VERIFIED');
    expect(h.data.customers.get(customer.customerId)?.verificationTier).toBe('VERIFIED');
    expect(h.audit.rows).toHaveLength(1);
    expect(h.audit.rows[0]).toMatchObject({
      actorType: 'STAFF',
      actorId,
      action: 'CUSTOMER_TIER_UPGRADED',
      entityId: customer.customerId,
    });
    expect([...h.data.evidence]).toHaveLength(1);
    expect(h.outbox.rows.map((row) => row.eventType)).toEqual(['CustomerTierUpgraded']);
  });

  it('S2-WALLET-02 - repeating for a VERIFIED customer returns the view without new rows', async () => {
    const h = build();
    const customer = h.data.seed('VERIFIED');

    const view = (await h.upgrade.upgrade(
      customer.customerId,
      'KYC-REF-2026-002',
      randomUUID(),
    )) as {
      verificationTier: string;
    };

    expect(view.verificationTier).toBe('VERIFIED');
    expect(h.audit.rows).toHaveLength(0);
    expect(h.data.evidence.size).toBe(0);
    expect(h.outbox.rows).toHaveLength(0);
  });

  it('S2-WALLET-02 - the same evidence hash cannot verify a second customer', async () => {
    const h = build();
    const first = h.data.seed('BASIC');
    const second = h.data.seed('BASIC');
    const evidence = 'KYC-REF-2026-003';

    await h.upgrade.upgrade(first.customerId, evidence, randomUUID());
    await expect(
      h.upgrade.upgrade(second.customerId, evidence, randomUUID()),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.data.customers.get(second.customerId)?.verificationTier).toBe('BASIC');
  });

  it('S2-WALLET-02 - an unknown customer is 404', async () => {
    const h = build();
    await expect(
      h.upgrade.upgrade(randomUUID(), 'KYC-REF-2026-004', randomUUID()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
