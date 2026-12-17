import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type {
  LimitRule,
  VerificationTier,
} from '../../apps/s4-fraud-risk/src/fraud-checks/entities/limit-rule.entity';
import {
  CreateLimitRuleRequestDto,
  LimitRulesQueryDto,
  parseIdempotencyKey,
} from '../../apps/s4-fraud-risk/src/fraud-checks/dto/limit-rules.dto';
import {
  encodeLimitRuleCursor,
  type LimitRuleCursorPosition,
} from '../../apps/s4-fraud-risk/src/fraud-checks/domain/limit-rule-cursor';
import {
  LimitConfigService,
  hashLimitRulePayload,
} from '../../apps/s4-fraud-risk/src/fraud-checks/limit-config-service.service';
import { FraudCheckService } from '../../apps/s4-fraud-risk/src/fraud-checks/fraud-check.service';
import {
  AuditRecordRepository,
  type AuditEntry,
} from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/audit-record.repository';
import {
  IdempotencyRecordRepository,
  type IdempotencyClaim,
  type IdempotencyClaimInput,
  type IdempotencyRecordState,
} from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/idempotency-record.repository';
import {
  LimitRuleRepository,
  LimitRuleVersionConflictError,
  type LimitRulePageQuery,
  type NewLimitRule,
} from '../../apps/s4-fraud-risk/src/fraud-checks/repositories/limit-rule.repository';
import {
  ActorContextPort,
  type ActorContext,
} from '../../apps/s4-fraud-risk/src/fraud-checks/ports/actor-context.port';
import { RequestActorContextAdapter } from '../../apps/s4-fraud-risk/src/fraud-checks/adapters/request-actor-context.adapter';
import type { Request } from 'express';
import {
  FraudTransaction,
  UnitOfWork,
} from '../../apps/s4-fraud-risk/src/fraud-checks/ports/unit-of-work.port';

interface PendingWrite {
  apply: () => void;
}

class FakeTransaction extends FraudTransaction {
  constructor(readonly pending: PendingWrite[]) {
    super(pending);
  }
}

class FakeUnitOfWork extends UnitOfWork {
  commits = 0;
  rollbacks = 0;

  async run<T>(work: (transaction: FraudTransaction) => Promise<T>): Promise<T> {
    const pending: PendingWrite[] = [];
    const transaction = new FakeTransaction(pending);
    try {
      const result = await work(transaction);
      for (const write of pending) write.apply();
      this.commits += 1;
      return result;
    } catch (error) {
      this.rollbacks += 1;
      throw error;
    }
  }
}

const row = (overrides: Partial<Record<keyof LimitRule, unknown>> = {}): LimitRule =>
  ({
    limitRuleId: '00000000-0000-4000-8000-000000000001',
    verificationTier: 'BASIC',
    version: 1,
    minPaymentEgp: '5.00',
    maxPaymentEgp: '1000.00',
    singlePaymentCapEgp: '500.00',
    dailyAllowanceEgp: '5000.00',
    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    effectiveTo: null,
    createdByStaffId: '00000000-0000-4000-8000-0000000000aa',
    ...overrides,
  }) as unknown as LimitRule;

const compare = (left: LimitRule, right: LimitRule): number =>
  right.effectiveFrom.getTime() - left.effectiveFrom.getTime() ||
  right.version - left.version ||
  right.limitRuleId.localeCompare(left.limitRuleId);

class FakeLimitRuleRepository extends LimitRuleRepository {
  rows: LimitRule[] = [];
  conflictsRemaining = 0;
  readonly writes: Array<{ operation: string; transaction?: FraudTransaction }> = [];

  private add(next: LimitRule): void {
    if (
      this.rows.some(
        (existing) =>
          existing.verificationTier === next.verificationTier && existing.version === next.version,
      )
    ) {
      throw new LimitRuleVersionConflictError();
    }
    this.rows.push(next);
  }

  async save(rule: LimitRule): Promise<LimitRule> {
    this.rows = this.rows.filter((existing) => existing.limitRuleId !== rule.limitRuleId);
    this.rows.push(rule);
    return rule;
  }

  async findEffective(tier: VerificationTier, date: Date): Promise<LimitRule | null> {
    return (
      this.rows
        .filter(
          (rule) =>
            rule.verificationTier === tier &&
            rule.effectiveFrom <= date &&
            (rule.effectiveTo === null || rule.effectiveTo > date),
        )
        .sort((left, right) => right.version - left.version)[0] ?? null
    );
  }

  async findByTier(tier: VerificationTier): Promise<LimitRule[]> {
    return this.rows.filter((rule) => rule.verificationTier === tier);
  }

  async findById(id: string): Promise<LimitRule | null> {
    return this.rows.find((rule) => rule.limitRuleId === id) ?? null;
  }

  async findMany(): Promise<LimitRule[]> {
    return [...this.rows];
  }

  async findMaxVersion(tier: VerificationTier): Promise<number> {
    return this.rows
      .filter((rule) => rule.verificationTier === tier)
      .reduce((max, rule) => Math.max(max, rule.version), 0);
  }

  async findPage(query: LimitRulePageQuery): Promise<LimitRule[]> {
    return this.rows
      .filter(
        (rule) =>
          (!query.verificationTier || rule.verificationTier === query.verificationTier) &&
          (!query.effectiveAt ||
            (rule.effectiveFrom <= query.effectiveAt &&
              (rule.effectiveTo === null || rule.effectiveTo > query.effectiveAt))) &&
          (!query.after ||
            compare(rule, {
              ...rule,
              effectiveFrom: query.after.effectiveFrom,
              version: query.after.version,
              limitRuleId: query.after.limitRuleId,
            }) > 0),
      )
      .sort(compare)
      .slice(0, query.take);
  }

  async create(data: NewLimitRule, transaction?: FraudTransaction): Promise<LimitRule> {
    this.writes.push({ operation: 'create', transaction });
    if (this.conflictsRemaining > 0) {
      this.conflictsRemaining -= 1;
      throw new LimitRuleVersionConflictError();
    }
    const created = row({
      ...data,
      limitRuleId: `00000000-0000-4000-8000-${String(this.rows.length + 1).padStart(12, '0')}`,
      effectiveTo: data.effectiveTo ?? null,
    });
    if (transaction instanceof FakeTransaction) {
      transaction.pending.push({ apply: () => this.add(created) });
    } else {
      this.add(created);
    }
    return created;
  }
}

class FakeAuditRecordRepository extends AuditRecordRepository {
  entries: AuditEntry[] = [];
  transactions: Array<FraudTransaction | undefined> = [];
  failNext = false;

  async append(entry: AuditEntry, transaction?: FraudTransaction): Promise<void> {
    this.transactions.push(transaction);
    if (this.failNext) {
      throw new Error('audit store unavailable');
    }
    if (transaction instanceof FakeTransaction) {
      transaction.pending.push({ apply: () => this.entries.push(entry) });
    } else {
      this.entries.push(entry);
    }
  }
}

const keyOf = (input: IdempotencyClaimInput): string =>
  `${input.actorType}:${input.actorId}:${input.endpoint}:${input.idempotencyKey}`;

class FakeIdempotencyRecordRepository extends IdempotencyRecordRepository {
  readonly records = new Map<string, IdempotencyRecordState>();
  readonly completions: Array<FraudTransaction | undefined> = [];

  async claim(input: IdempotencyClaimInput): Promise<IdempotencyClaim> {
    const existing = this.records.get(keyOf(input));
    if (existing) {
      return {
        record: existing,
        claimed: false,
        payloadHashMatches: existing.payloadHash === input.payloadHash,
      };
    }
    const record: IdempotencyRecordState = {
      ...input,
      idempotencyId: '00000000-0000-4000-8000-0000000000bb',
      status: 'IN_FLIGHT',
      responseSnapshot: null,
      responseStatus: null,
      completedAt: null,
    };
    this.records.set(keyOf(input), record);
    return { record, claimed: true, payloadHashMatches: true };
  }

  async find(): Promise<IdempotencyRecordState | null> {
    return null;
  }

  async complete(record: IdempotencyRecordState, transaction?: FraudTransaction): Promise<void> {
    this.completions.push(transaction);
    const update = (): void => {
      this.records.set(keyOf(record), record);
    };
    if (transaction instanceof FakeTransaction) {
      transaction.pending.push({ apply: update });
    } else {
      update();
    }
  }
}

class FakeActorContextPort extends ActorContextPort {
  actor?: ActorContext;
  error?: Error;

  async current(): Promise<ActorContext> {
    if (this.error) throw this.error;
    if (!this.actor) throw new ForbiddenException('missing actor');
    return this.actor;
  }
}

const STAFF: ActorContext = {
  actorId: '00000000-0000-4000-8000-0000000000c1',
  actorType: 'STAFF',
  sessionId: '00000000-0000-4000-8000-0000000000c2',
  roles: ['ADMIN'],
};

const validRequest = (overrides: Partial<CreateLimitRuleRequestDto> = {}) => ({
  verificationTier: 'BASIC' as const,
  minPaymentEgp: '5.00',
  maxPaymentEgp: '1000.00',
  singlePaymentCapEgp: '500.00',
  dailyAllowanceEgp: '5000.00',
  effectiveFrom: '2026-12-05T00:00:00.000Z',
  effectiveTo: null,
  ...overrides,
});

describe('S4 limit rule admin endpoints', () => {
  let rules: FakeLimitRuleRepository;
  let audit: FakeAuditRecordRepository;
  let idempotency: FakeIdempotencyRecordRepository;
  let unitOfWork: FakeUnitOfWork;
  let actors: FakeActorContextPort;
  let limits: LimitConfigService;
  let service: FraudCheckService;

  beforeEach(() => {
    rules = new FakeLimitRuleRepository();
    audit = new FakeAuditRecordRepository();
    idempotency = new FakeIdempotencyRecordRepository();
    unitOfWork = new FakeUnitOfWork();
    actors = new FakeActorContextPort();
    actors.actor = STAFF;
    limits = new LimitConfigService(rules, audit, idempotency, unitOfWork);
    service = new FraudCheckService(limits, actors);
  });

  describe('S4-FRAUD-01 - listLimitRules', () => {
    it('S4-FRAUD-01 - returns paginated limit rules', async () => {
      rules.rows = [
        row({ version: 1, effectiveFrom: new Date('2026-01-01T00:00:00.000Z') }),
        row({ version: 2, effectiveFrom: new Date('2026-02-01T00:00:00.000Z') }),
        row({ version: 3, effectiveFrom: new Date('2026-03-01T00:00:00.000Z') }),
      ];

      const first = await service.listLimitRules(plainToInstance(LimitRulesQueryDto, { limit: 2 }));
      expect(first.items.map((item) => item.version)).toEqual([3, 2]);
      expect(first.nextCursor).toEqual(expect.any(String));

      const second = await service.listLimitRules(
        plainToInstance(LimitRulesQueryDto, { limit: 2, cursor: first.nextCursor ?? undefined }),
      );
      expect(second.items.map((item) => item.version)).toEqual([1]);
      expect(second.nextCursor).toBeNull();
    });

    it('S4-FRAUD-01 - filters by verificationTier and effectiveAt', async () => {
      rules.rows = [
        row({ version: 1, effectiveFrom: new Date('2026-01-01T00:00:00.000Z') }),
        row({
          limitRuleId: '00000000-0000-4000-8000-000000000002',
          verificationTier: 'VERIFIED',
          version: 1,
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        }),
        row({
          limitRuleId: '00000000-0000-4000-8000-000000000003',
          version: 2,
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
          effectiveTo: new Date('2026-02-01T00:00:00.000Z'),
        }),
      ];

      const page = await service.listLimitRules(
        plainToInstance(LimitRulesQueryDto, {
          verificationTier: 'BASIC',
          effectiveAt: '2026-03-01T00:00:00.000Z',
        }),
      );

      expect(page.items.map((item) => item.limitRuleId)).toEqual([
        '00000000-0000-4000-8000-000000000001',
      ]);
      expect(page.items[0].minPaymentEgp).toBe('5.00');
      expect(page.items[0].effectiveFrom).toBe('2026-01-01T00:00:00.000Z');
    });

    it('S4-FRAUD-01 - returns nextCursor null on the last page', async () => {
      rules.rows = [row({ version: 1 })];

      const page = await service.listLimitRules(plainToInstance(LimitRulesQueryDto, { limit: 25 }));

      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
    });

    it('S4-FRAUD-01 - rejects a malformed cursor', async () => {
      await expect(
        service.listLimitRules(plainToInstance(LimitRulesQueryDto, { cursor: 'not-a-cursor' })),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('S4-FRAUD-01 - rejects an expired cursor', async () => {
      const position: LimitRuleCursorPosition = {
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        version: 1,
        limitRuleId: '00000000-0000-4000-8000-000000000001',
      };
      const cursor = encodeLimitRuleCursor(position, new Date(Date.now() - 25 * 60 * 60 * 1000));

      await expect(
        service.listLimitRules(plainToInstance(LimitRulesQueryDto, { cursor })),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('S4-FRAUD-02 - createLimitRule', () => {
    it('S4-FRAUD-02 - creates the next versioned limit rule for the tier', async () => {
      rules.rows = [row({ version: 3 })];

      const created = await service.createLimitRule(validRequest());

      expect(created.version).toBe(4);
      expect(created.verificationTier).toBe('BASIC');
      expect(created.createdByStaffId).toBe(STAFF.actorId);
      expect(rules.rows).toHaveLength(2);
    });

    it('S4-FRAUD-02 - applies to the next check without restart', async () => {
      const created = await service.createLimitRule(validRequest());
      const at = new Date('2026-12-06T00:00:00.000Z');

      await expect(limits.getEffective('BASIC', at)).resolves.toMatchObject({
        limitRuleId: created.limitRuleId,
      });

      const externallyAdded = row({
        limitRuleId: '00000000-0000-4000-8000-000000000099',
        version: 99,
      });
      rules.rows.push(externallyAdded);

      await expect(limits.getEffective('BASIC', at)).resolves.toMatchObject({
        limitRuleId: externallyAdded.limitRuleId,
      });
    });

    it('S4-FRAUD-02 - writes the audit record in the same transaction as the rule', async () => {
      await service.createLimitRule(validRequest(), 'idem-key-0001');

      const ruleTransaction = rules.writes[0].transaction;
      expect(ruleTransaction).toBeInstanceOf(FakeTransaction);
      expect(audit.transactions).toEqual([ruleTransaction]);
      expect(idempotency.completions).toEqual([ruleTransaction]);
      expect(audit.entries).toHaveLength(1);
      expect(audit.entries[0]).toMatchObject({
        actorType: 'STAFF',
        actorId: STAFF.actorId,
        action: 'LIMIT_RULE_CREATE',
        entityType: 'LimitRule',
      });
      const sevenYears = 7 * 365 * 24 * 60 * 60 * 1000;
      expect(
        audit.entries[0].retentionUntil.getTime() - audit.entries[0].occurredAt.getTime(),
      ).toBeGreaterThanOrEqual(sevenYears);
    });

    it('S4-FRAUD-02 - rolls back the rule when the audit write fails', async () => {
      audit.failNext = true;

      await expect(service.createLimitRule(validRequest())).rejects.toThrow(
        'audit store unavailable',
      );

      expect(rules.rows).toEqual([]);
      expect(audit.entries).toEqual([]);
    });

    it('S4-FRAUD-02 - recomputes the version after a unique conflict', async () => {
      rules.rows = [row({ version: 1 })];
      rules.conflictsRemaining = 1;

      const created = await service.createLimitRule(validRequest());

      expect(created.version).toBe(2);
      expect(rules.writes).toHaveLength(2);
    });

    it('S4-FRAUD-02 - maps version retry exhaustion to 409 STATE_CONFLICT', async () => {
      rules.conflictsRemaining = 3;

      await expect(service.createLimitRule(validRequest())).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'STATE_CONFLICT' }),
      });
    });

    it('S4-FRAUD-02 - rejects a request without trusted actor context', async () => {
      actors.error = new ForbiddenException('missing actor');

      await expect(service.createLimitRule(validRequest())).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(rules.writes).toEqual([]);
    });

    it('S4-FRAUD-02 - rejects a non-staff actor', async () => {
      actors.actor = { ...STAFF, actorType: 'CUSTOMER' };

      await expect(service.createLimitRule(validRequest())).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(rules.writes).toEqual([]);
    });

    it('S4-FRAUD-02 - uses the gateway staff actor for audit and idempotency', async () => {
      await service.createLimitRule(validRequest(), 'idem-key-0002');

      expect(audit.entries[0].actorId).toBe(STAFF.actorId);
      expect([...idempotency.records.values()][0]).toMatchObject({
        actorId: STAFF.actorId,
        actorType: 'STAFF',
        endpoint: 'POST /admin/limit-rules',
      });
    });

    it('S4-FRAUD-02 - replays the same idempotency key with the same payload', async () => {
      const first = await service.createLimitRule(validRequest(), 'idem-key-0003');
      const second = await service.createLimitRule(validRequest(), 'idem-key-0003');

      expect(second).toEqual(first);
      expect(rules.rows).toHaveLength(1);
      expect(audit.entries).toHaveLength(1);
    });

    it('S4-FRAUD-02 - rejects the same idempotency key with a different payload', async () => {
      await service.createLimitRule(validRequest(), 'idem-key-0004');

      await expect(
        service.createLimitRule(validRequest({ dailyAllowanceEgp: '9000.00' }), 'idem-key-0004'),
      ).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
      });
      expect(rules.rows).toHaveLength(1);
    });

    it('S4-FRAUD-02 - rejects an in-flight duplicate without a partial result', async () => {
      const request = plainToInstance(CreateLimitRuleRequestDto, validRequest());
      idempotency.records.set(`STAFF:${STAFF.actorId}:POST /admin/limit-rules:idem-key-0005`, {
        idempotencyId: '00000000-0000-4000-8000-0000000000dd',
        actorType: 'STAFF',
        actorId: STAFF.actorId,
        endpoint: 'POST /admin/limit-rules',
        idempotencyKey: 'idem-key-0005',
        payloadHash: hashLimitRulePayload(request),
        status: 'IN_FLIGHT',
        startedAt: new Date(),
        retentionUntil: new Date(),
        responseSnapshot: null,
        responseStatus: null,
        completedAt: null,
      });

      await expect(service.createLimitRule(request, 'idem-key-0005')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'STATE_CONFLICT' }),
      });
      expect(rules.rows).toEqual([]);
    });
  });

  describe('S4-FRAUD-02 - gateway actor context', () => {
    const adapterFor = (headers: Record<string, string | string[] | undefined>) =>
      new RequestActorContextAdapter({ headers } as unknown as Request);

    it('S4-FRAUD-02 - rejects a request without actor headers', async () => {
      await expect(adapterFor({}).current()).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('S4-FRAUD-02 - rejects a non-UUID actor id', async () => {
      await expect(
        adapterFor({
          'x-actor-id': 'not-a-uuid',
          'x-actor-type': 'STAFF',
          'x-session-id': 'session',
        }).current(),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('S4-FRAUD-02 - reads the gateway principal and informational roles', async () => {
      await expect(
        adapterFor({
          'x-actor-id': STAFF.actorId,
          'x-actor-type': 'STAFF',
          'x-session-id': STAFF.sessionId,
          'x-actor-roles': 'ADMIN, AUDITOR',
        }).current(),
      ).resolves.toEqual({
        actorId: STAFF.actorId,
        actorType: 'STAFF',
        sessionId: STAFF.sessionId,
        roles: ['ADMIN', 'AUDITOR'],
      });
    });
  });

  describe('S4-FRAUD-02 - request invariants', () => {
    const errors = async (value: object): Promise<number> =>
      (
        await validate(plainToInstance(CreateLimitRuleRequestDto, value), {
          whitelist: true,
          forbidNonWhitelisted: true,
        })
      ).length;

    it.each([
      ['minimum below 5.00 EGP', { minPaymentEgp: '4.99' }],
      [
        'maximum above 10,000.00 EGP',
        { maxPaymentEgp: '10000.01', singlePaymentCapEgp: '10000.00' },
      ],
      ['min greater than max', { minPaymentEgp: '2000.00' }],
      ['cap greater than max', { singlePaymentCapEgp: '1000.01' }],
      ['daily allowance not positive', { dailyAllowanceEgp: '0.00' }],
      ['effectiveTo not after effectiveFrom', { effectiveTo: '2026-12-05T00:00:00.000Z' }],
      ['unknown field', { unexpected: 'value' }],
    ])('S4-FRAUD-02 - rejects %s', async (_title, overrides) => {
      await expect(errors(validRequest(overrides))).resolves.toBeGreaterThan(0);
    });

    it('S4-FRAUD-02 - accepts the documented boundary values', async () => {
      await expect(
        errors(
          validRequest({
            minPaymentEgp: '5.00',
            maxPaymentEgp: '10000.00',
            singlePaymentCapEgp: '10000.00',
            dailyAllowanceEgp: '0.01',
          }),
        ),
      ).resolves.toBe(0);
    });
  });

  describe('S4-FRAUD-02 - idempotency key boundary', () => {
    it.each([8, 128])('S4-FRAUD-02 - accepts a %i character key', (length) => {
      const key = 'k'.repeat(length);
      expect(parseIdempotencyKey(key)).toBe(key);
    });

    it.each([7, 129])('S4-FRAUD-02 - rejects a %i character key', (length) => {
      expect(() => parseIdempotencyKey('k'.repeat(length))).toThrow(BadRequestException);
    });

    it('S4-FRAUD-02 - rejects characters outside visible ASCII', () => {
      expect(() => parseIdempotencyKey('key with space')).toThrow(BadRequestException);
    });

    it('S4-FRAUD-02 - treats an absent key as optional', () => {
      expect(parseIdempotencyKey(undefined)).toBeUndefined();
    });
  });
});
