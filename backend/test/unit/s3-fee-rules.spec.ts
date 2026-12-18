import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { decodeCursor } from '../../apps/s3-payment-orchestration/src/common/keyset-cursor';
import { hashFeeRulePayload } from '../../apps/s3-payment-orchestration/src/fees-commissions/domain/fee-rule-validation';
import { FEE_RULE_CREATE_ENDPOINT } from '../../apps/s3-payment-orchestration/src/fees-commissions/fee-rule-versioning-service.service';
import type { CreateFeeRuleRequestDto } from '../../apps/s3-payment-orchestration/src/fees-commissions/dto/fees-commissions.dto';
import { FeeRulesQueryDto } from '../../apps/s3-payment-orchestration/src/fees-commissions/dto/fees-commissions.dto';
import { buildS3, feeRule, uuid } from '../doubles/s3-fakes';

const query = (overrides: Partial<FeeRulesQueryDto> = {}): FeeRulesQueryDto =>
  Object.assign(new FeeRulesQueryDto(), overrides);

const request = (overrides: Partial<CreateFeeRuleRequestDto> = {}): CreateFeeRuleRequestDto =>
  ({
    billerId: uuid(10),
    formulaType: 'FLAT',
    flatAmountEgp: '2.50',
    effectiveFrom: '2026-12-05T00:00:00.000Z',
    ...overrides,
  }) as CreateFeeRuleRequestDto;

const row = (overrides: Record<string, unknown> = {}) => feeRule(overrides);

describe('S3 fee rule admin endpoints', () => {
  describe('S3-FEE-01 - listFeeRules', () => {
    it('S3-FEE-01 - rejects callers without ADMIN or AUDITOR role', async () => {
      const built = buildS3();
      built.actors.currentActor = { ...built.actors.currentActor, roles: ['SUPPORT'] } as any;
      await expect(built.fees.listFeeRules(query())).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('S3-FEE-01 - allows AUDITOR to list fee rules', async () => {
      const built = buildS3();
      built.actors.currentActor = { ...built.actors.currentActor, roles: ['AUDITOR'] } as any;
      built.feeRules.rows.push(row());
      await expect(built.fees.listFeeRules(query())).resolves.toMatchObject({
        items: [expect.any(Object)],
      });
    });

    it('S3-FEE-01 - returns a page ordered by effectiveFrom, version and id descending', async () => {
      const built = buildS3();
      built.feeRules.rows.push(
        row({ version: 1, effectiveFrom: new Date('2026-01-01T00:00:00Z') }),
        row({
          feeRuleId: uuid(102),
          version: 2,
          effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        }),
        row({ feeRuleId: uuid(103), version: 1, effectiveFrom: new Date('2026-03-01T00:00:00Z') }),
      );

      const page = await built.fees.listFeeRules(query({ limit: 2 }));

      expect(page.items.map((item) => item.feeRuleId)).toEqual([uuid(103), uuid(102)]);
      expect(page.nextCursor).toEqual(expect.any(String));
    });

    it('S3-FEE-01 - filters by billerId', async () => {
      const built = buildS3();
      built.feeRules.rows.push(
        row({ billerId: uuid(10) }),
        row({ feeRuleId: uuid(102), billerId: uuid(11) }),
      );

      const page = await built.fees.listFeeRules(query({ billerId: uuid(11) }));

      expect(page.items.map((item) => item.feeRuleId)).toEqual([uuid(102)]);
    });

    it('S3-FEE-01 - effectiveAt returns only versions whose window contains the instant', async () => {
      const built = buildS3();
      built.feeRules.rows.push(
        row({
          feeRuleId: uuid(101),
          version: 1,
          effectiveFrom: new Date('2026-01-01T00:00:00Z'),
          effectiveTo: new Date('2026-03-01T00:00:00Z'),
        }),
        row({
          feeRuleId: uuid(102),
          version: 2,
          effectiveFrom: new Date('2026-02-01T00:00:00Z'),
          effectiveTo: null,
        }),
        row({
          feeRuleId: uuid(103),
          version: 3,
          effectiveFrom: new Date('2026-06-01T00:00:00Z'),
          effectiveTo: null,
        }),
      );

      const page = await built.fees.listFeeRules(
        query({ effectiveAt: '2026-02-15T00:00:00.000Z' }),
      );

      expect(page.items.map((item) => item.version)).toEqual([2, 1]);
    });

    it('S3-FEE-01 - a full page returns nextCursor from the last row', async () => {
      const built = buildS3();
      const newest = row({ version: 3, effectiveFrom: new Date('2026-03-01T00:00:00Z') });
      const middle = row({
        feeRuleId: uuid(102),
        version: 2,
        effectiveFrom: new Date('2026-02-01T00:00:00Z'),
      });
      built.feeRules.rows.push(newest, middle, row({ feeRuleId: uuid(103), version: 1 }));

      const page = await built.fees.listFeeRules(query({ limit: 2 }));

      expect(decodeCursor('fee-rules.list', page.nextCursor!)).toEqual({
        at: middle.effectiveFrom,
        id: middle.feeRuleId,
        rank: middle.version,
      });
    });

    it('S3-FEE-01 - the last page returns nextCursor null', async () => {
      const built = buildS3();
      built.feeRules.rows.push(row());

      const page = await built.fees.listFeeRules(query({ limit: 25 }));

      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
    });

    it('S3-FEE-01 - a malformed or expired cursor is 400', async () => {
      const built = buildS3();

      await expect(
        built.fees.listFeeRules(query({ cursor: 'not-a-cursor' })),
      ).rejects.toBeInstanceOf(BadRequestException);

      const issuedAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
      const expired = Buffer.from(
        JSON.stringify({
          s: 'fee-rules.list',
          t: new Date('2026-01-01T00:00:00Z').toISOString(),
          id: uuid(100),
          r: 1,
          iat: issuedAt.toISOString(),
        }),
      ).toString('base64url');
      await expect(built.fees.listFeeRules(query({ cursor: expired }))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('S3-FEE-01 - the view maps money to strings and dates to ISO', async () => {
      const built = buildS3();
      built.feeRules.rows.push(
        row({
          flatAmountEgp: '2.5',
          effectiveFrom: new Date('2026-01-01T00:00:00Z'),
          effectiveTo: new Date('2026-02-01T00:00:00Z'),
        }),
      );

      const [item] = (await built.fees.listFeeRules(query())).items;

      expect(item).toMatchObject({
        flatAmountEgp: '2.50',
        effectiveFrom: '2026-01-01T00:00:00.000Z',
        effectiveTo: '2026-02-01T00:00:00.000Z',
        rateBps: null,
      });
    });
  });

  describe('S3-FEE-02 - createFeeRule', () => {
    it('S3-FEE-02 - assigns max version + 1 per biller', async () => {
      const built = buildS3();
      built.feeRules.rows.push(row({ version: 3 }));

      const created = await built.fees.createFeeRule(request());

      expect(created.version).toBe(4);
      expect(built.feeRules.rows).toHaveLength(2);
    });

    it('S3-FEE-02 - versions are independent for different billers', async () => {
      const built = buildS3();
      built.feeRules.rows.push(row({ billerId: uuid(10), version: 5 }));

      const created = await built.fees.createFeeRule(request({ billerId: uuid(11) }));

      expect(created.version).toBe(1);
    });

    it('S3-FEE-02 - an overlapping rule wins by version inside the overlap and the older rule resumes after effectiveTo', async () => {
      const built = buildS3();
      const first = await built.fees.createFeeRule(
        request({
          effectiveFrom: '2026-01-01T00:00:00.000Z',
          effectiveTo: null,
        }),
      );
      const second = await built.fees.createFeeRule(
        request({
          effectiveFrom: '2026-02-01T00:00:00.000Z',
          effectiveTo: '2026-03-01T00:00:00.000Z',
        }),
      );

      await expect(
        built.feeRules.findEffective(uuid(10), new Date('2026-02-15T00:00:00Z')),
      ).resolves.toMatchObject({ feeRuleId: second.feeRuleId, version: 2 });
      await expect(
        built.feeRules.findEffective(uuid(10), new Date('2026-04-01T00:00:00Z')),
      ).resolves.toMatchObject({ feeRuleId: first.feeRuleId, version: 1 });
    });

    it('S3-FEE-02 - a unique conflict recomputes the version', async () => {
      const built = buildS3();
      built.feeRules.rows.push(row({ version: 1 }));
      built.feeRules.conflictsRemaining = 1;

      const created = await built.fees.createFeeRule(request());

      expect(created.version).toBe(2);
      expect(built.feeRules.writes).toHaveLength(2);
    });

    it('S3-FEE-02 - retry exhaustion is 409 STATE_CONFLICT', async () => {
      const built = buildS3();
      built.feeRules.conflictsRemaining = 3;

      await expect(built.fees.createFeeRule(request())).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'STATE_CONFLICT' }),
      });
    });

    it('S3-FEE-02 - the audit row commits in the same transaction as the rule', async () => {
      const built = buildS3();

      await built.fees.createFeeRule(request(), 'idem-key-0001');

      const transaction = built.feeRules.writes[0].transaction;
      expect(transaction).toBeDefined();
      expect(built.audit.transactions).toEqual([transaction]);
      expect(built.idempotencyRows.completions).toEqual([transaction]);
      expect(built.audit.entries[0]).toMatchObject({
        actorType: 'STAFF',
        actorId: built.actors.currentActor.actorId,
        action: 'FEE_RULE_CREATE',
        entityType: 'FeeRule',
      });
    });

    it('S3-FEE-02 - an audit failure rolls the rule back', async () => {
      const built = buildS3();
      built.audit.failNext = true;

      await expect(built.fees.createFeeRule(request())).rejects.toThrow('audit store unavailable');

      expect(built.feeRules.rows).toEqual([]);
      expect(built.audit.entries).toEqual([]);
      expect(built.unitOfWork.rollbacks).toBe(1);
    });

    it('S3-FEE-02 - the same idempotency key and hash replays the stored 201', async () => {
      const built = buildS3();

      const first = await built.fees.createFeeRule(request(), 'idem-key-0002');
      const second = await built.fees.createFeeRule(request(), 'idem-key-0002');

      expect(second).toEqual(first);
      expect(built.feeRules.rows).toHaveLength(1);
      expect(built.audit.entries).toHaveLength(1);
    });

    it('S3-FEE-02 - the same key with a different hash is 409 IDEMPOTENCY_KEY_REUSED', async () => {
      const built = buildS3();
      await built.fees.createFeeRule(request(), 'idem-key-0003');

      await expect(
        built.fees.createFeeRule(request({ flatAmountEgp: '9.00' }), 'idem-key-0003'),
      ).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
      });
      expect(built.feeRules.rows).toHaveLength(1);
    });

    it('S3-FEE-02 - an in-flight duplicate is 409 STATE_CONFLICT', async () => {
      const built = buildS3();
      const input = request();
      await built.idempotency.claim({
        actorType: 'STAFF',
        actorId: built.actors.currentActor.actorId,
        endpoint: FEE_RULE_CREATE_ENDPOINT,
        key: 'idem-key-0004',
        hash: hashFeeRulePayload(input),
        now: new Date(),
        retentionUntil: new Date(),
      });

      await expect(built.fees.createFeeRule(input, 'idem-key-0004')).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'STATE_CONFLICT' }),
      });
      expect(built.feeRules.rows).toEqual([]);
    });

    it('S3-FEE-02 - a missing actor is 403 and a non-staff actor is 403', async () => {
      const built = buildS3();
      built.actors.error = new ForbiddenException('missing actor');

      await expect(built.fees.createFeeRule(request())).rejects.toBeInstanceOf(ForbiddenException);

      built.actors.error = undefined;
      built.actors.currentActor = {
        ...built.actors.currentActor,
        actorType: 'CUSTOMER',
        roles: [],
      };
      await expect(built.fees.createFeeRule(request())).rejects.toBeInstanceOf(ForbiddenException);
      expect(built.feeRules.rows).toEqual([]);
    });

    it('S3-FEE-02 - createdByStaffId is the gateway actor', async () => {
      const built = buildS3();

      const created = await built.fees.createFeeRule(request());

      expect(created.createdByStaffId).toBe(built.actors.currentActor.actorId);
    });

    it('S3-FEE-02 - effectiveTo must be after effectiveFrom', async () => {
      const built = buildS3();

      await expect(
        built.fees.createFeeRule(
          request({
            effectiveFrom: '2026-12-05T00:00:00.000Z',
            effectiveTo: '2026-12-05T00:00:00.000Z',
          }),
        ),
      ).rejects.toMatchObject({
        status: 422,
        response: expect.objectContaining({ code: 'FEE_RULE_INVALID' }),
      });
    });

    it('S3-FEE-02 - formula fields must match formulaType', async () => {
      const built = buildS3();

      await expect(
        built.fees.createFeeRule(request({ flatAmountEgp: null })),
      ).rejects.toMatchObject({ status: 422 });

      await expect(
        built.fees.createFeeRule(request({ formulaType: 'ZERO', flatAmountEgp: '2.50' })),
      ).rejects.toMatchObject({ status: 422 });

      await expect(
        built.fees.createFeeRule(
          request({ formulaType: 'PERCENT_WITH_FLOOR', flatAmountEgp: null }),
        ),
      ).rejects.toMatchObject({ status: 422 });
    });

    it('S3-FEE-02 - a TIERED rule keeps its below-threshold flat amount', async () => {
      const built = buildS3();

      const created = await built.fees.createFeeRule(
        request({
          formulaType: 'TIERED',
          flatAmountEgp: '2.00',
          rateBps: 400,
          tierThresholdEgp: '200.00',
        }),
      );

      expect(created).toMatchObject({
        formulaType: 'TIERED',
        flatAmountEgp: '2.00',
        rateBps: 400,
        tierThresholdEgp: '200.00',
      });
    });

    it('S3-FEE-02 - TIERED requires flatAmountEgp, rateBps and tierThresholdEgp', async () => {
      const fields = {
        formulaType: 'TIERED' as const,
        flatAmountEgp: '2.00',
        rateBps: 400,
        tierThresholdEgp: '200.00',
      };

      for (const missing of ['flatAmountEgp', 'rateBps', 'tierThresholdEgp'] as const) {
        const built = buildS3();
        await expect(
          built.fees.createFeeRule(request({ ...fields, [missing]: null })),
        ).rejects.toMatchObject({ status: 422 });
      }
    });

    it('S3-FEE-02 - minFeeEgp must not exceed maxFeeEgp', async () => {
      const built = buildS3();

      await expect(
        built.fees.createFeeRule(request({ minFeeEgp: '5.00', maxFeeEgp: '1.00' })),
      ).rejects.toMatchObject({
        status: 422,
        response: expect.objectContaining({ code: 'FEE_RULE_INVALID' }),
      });
    });
  });
});
