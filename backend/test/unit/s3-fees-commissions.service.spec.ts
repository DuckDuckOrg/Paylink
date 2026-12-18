import { jest } from '@jest/globals';
import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { FeesCommissionsService } from '../../apps/s3-payment-orchestration/src/fees-commissions/fees-commissions.service';
import { FeeRuleVersionConflictError } from '../../apps/s3-payment-orchestration/src/fees-commissions/repositories/fee-rule.repository';
import type {
  CreateFeeRuleRequestDto,
  CreatePromotionRequestDto,
  FeeRulesQueryDto,
  PromotionsQueryDto,
  UpdatePromotionRequestDto,
} from '../../apps/s3-payment-orchestration/src/fees-commissions/dto/fees-commissions.dto';

interface ActorContext {
  actorId: string;
  actorType: string;
}

interface FeeServiceUnderTest {
  listFeeRules(query: FeeRulesQueryDto): Promise<{ items: unknown[]; nextCursor: string | null }>;
  createFeeRule(
    request: CreateFeeRuleRequestDto,
    actor: ActorContext,
    idempotencyKey?: string,
  ): Promise<unknown>;
  listPromotions(
    query: PromotionsQueryDto,
  ): Promise<{ items: unknown[]; nextCursor: string | null }>;
  createPromotion(
    request: CreatePromotionRequestDto,
    actor: ActorContext,
    idempotencyKey?: string,
  ): Promise<unknown>;
  updatePromotion(
    promotionId: string,
    request: UpdatePromotionRequestDto,
    actor: ActorContext,
  ): Promise<unknown>;
}

const ServiceCtor = FeesCommissionsService as unknown as new (
  ...args: unknown[]
) => FeeServiceUnderTest;

const ACTOR: ActorContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  actorType: 'STAFF',
};
const BILLER_ID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';

const feeRule = (version: number) => ({
  feeRuleId: `00000000-0000-4000-8000-${String(version).padStart(12, '0')}`,
  billerId: BILLER_ID,
  version,
  formulaType: 'FLAT',
  flatAmountEgp: '2.50',
  rateBps: null,
  minFeeEgp: null,
  maxFeeEgp: null,
  tierThresholdEgp: null,
  effectiveFrom: new Date('2026-12-01T00:00:00Z'),
  effectiveTo: null,
  createdByStaffId: ACTOR.actorId,
});

const promotion = (overrides: Record<string, unknown> = {}) => ({
  promotionId: '00000000-0000-4000-8000-0000000000aa',
  billerId: BILLER_ID,
  name: 'Zero fee day',
  startsAt: new Date('2000-01-01T00:00:00Z'),
  endsAt: new Date('2999-01-01T00:00:00Z'),
  feeOverrideEgp: '0.00',
  status: 'SCHEDULED',
  createdByStaffId: ACTOR.actorId,
  ...overrides,
});

const makeDeps = () => {
  const tx = { marker: 'local-transaction' };
  const audit = { append: jest.fn(async () => undefined) };
  const idempotency = {
    claim: jest.fn(async () => ({ claimed: true, payloadHashMatches: true, record: {} })),
    complete: jest.fn(async () => undefined),
  };
  const billers = { exists: jest.fn(async () => true) };
  const unitOfWork = {
    run: jest.fn(async (work: (value: unknown) => Promise<unknown>) => work(tx)),
  };
  const feeRules = {
    findPage: jest.fn(async () => [feeRule(1), feeRule(2)]),
    findMaxVersion: jest.fn(async () => 1),
    create: jest.fn(async (data: Record<string, unknown>) => ({ ...feeRule(2), ...data })),
  };
  const promotions = {
    findPage: jest.fn(async () => [promotion(), promotion({ promotionId: 'other' })]),
    findById: jest.fn(async () => promotion()),
    create: jest.fn(async (data: Record<string, unknown>) => ({ ...promotion(), ...data })),
    update: jest.fn(async (_id: string, data: Record<string, unknown>) => ({
      ...promotion(),
      ...data,
    })),
  };
  return { tx, audit, idempotency, billers, unitOfWork, feeRules, promotions };
};

describe('S3-FEE-01 - listFeeRules', () => {
  it('S3-FEE-01 - pages newest version first and returns an opaque cursor', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = await service.listFeeRules({
      billerId: BILLER_ID,
      effectiveAt: '2026-12-18T00:00:00Z',
      limit: 1,
    });

    expect(deps.feeRules.findPage).toHaveBeenCalledWith(
      expect.objectContaining({
        billerId: BILLER_ID,
        effectiveAt: new Date('2026-12-18T00:00:00Z'),
        take: 2,
      }),
    );
    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).toEqual(expect.any(String));
  });
});

describe('S3-FEE-02 - createFeeRule', () => {
  const request: CreateFeeRuleRequestDto = {
    billerId: BILLER_ID,
    formulaType: 'FLAT',
    flatAmountEgp: '2.50',
    effectiveFrom: '2026-12-18T00:00:00Z',
  };

  it('S3-FEE-02 - assigns the next version and commits rule, audit and idempotency together', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = (await service.createFeeRule(request, ACTOR, 'fee-key-1')) as {
      version: number;
    };

    expect(deps.billers.exists).toHaveBeenCalledWith(BILLER_ID);
    expect(deps.idempotency.claim).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'fee-key-1',
        actorType: 'STAFF',
        actorId: ACTOR.actorId,
        endpoint: 'POST /admin/fee-rules',
      }),
    );
    expect(deps.feeRules.findMaxVersion).toHaveBeenCalledWith(BILLER_ID, deps.tx);
    expect(deps.feeRules.create).toHaveBeenCalledWith(
      expect.objectContaining({ version: 2, createdByStaffId: ACTOR.actorId }),
      deps.tx,
    );
    expect(deps.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'FEE_RULE_CREATE', entityId: expect.any(String) }),
      deps.tx,
    );
    expect(deps.idempotency.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'COMPLETED', responseStatus: 201 }),
      deps.tx,
    );
    expect(result.version).toBe(2);
  });

  it('S3-FEE-02 - retries a version conflict once before assigning the next version', async () => {
    const deps = makeDeps();
    deps.feeRules.create
      .mockRejectedValueOnce(new FeeRuleVersionConflictError())
      .mockImplementationOnce(async (data: Record<string, unknown>) => ({
        ...feeRule(3),
        ...data,
      }));
    deps.feeRules.findMaxVersion.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = (await service.createFeeRule(request, ACTOR)) as { version: number };

    expect(deps.feeRules.create).toHaveBeenCalledTimes(2);
    expect(result.version).toBe(3);
  });

  it('S3-FEE-02 - rejects a reused key with a different payload without writing', async () => {
    const deps = makeDeps();
    deps.idempotency.claim.mockResolvedValueOnce({
      claimed: false,
      payloadHashMatches: false,
      record: {},
    });
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    await expect(service.createFeeRule(request, ACTOR, 'fee-key-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(deps.unitOfWork.run).not.toHaveBeenCalled();
  });

  it('S3-FEE-02 - rejects a formula without its required amount fields', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    await expect(
      service.createFeeRule(
        { ...request, flatAmountEgp: undefined, formulaType: 'PERCENT_WITH_FLOOR' },
        ACTOR,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(deps.unitOfWork.run).not.toHaveBeenCalled();
  });

  it('S3-FEE-02 - rejects a missing actor context', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    await expect(
      service.createFeeRule(request, { actorId: '', actorType: 'CUSTOMER' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S3-FEE-02 - replays the stored rule on a completed idempotency key without writing', async () => {
    const deps = makeDeps();
    const stored = { feeRuleId: 'stored-rule', version: 9 };
    deps.idempotency.claim.mockResolvedValueOnce({
      claimed: false,
      payloadHashMatches: true,
      record: { status: 'COMPLETED', responseStatus: 201, responseSnapshot: stored },
    });
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = await service.createFeeRule(request, ACTOR, 'fee-key-1');

    expect(result).toEqual(stored);
    expect(deps.unitOfWork.run).not.toHaveBeenCalled();
    expect(deps.feeRules.create).not.toHaveBeenCalled();
  });
});

describe('S3-FEE-03 - listPromotions', () => {
  it('S3-FEE-03 - pages promotions and returns an opaque cursor', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = await service.listPromotions({ status: 'ACTIVE', limit: 1 });

    expect(deps.promotions.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ACTIVE', take: 2 }),
    );
    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).toEqual(expect.any(String));
  });
});

describe('S3-FEE-04 - createPromotion', () => {
  const request: CreatePromotionRequestDto = {
    billerId: BILLER_ID,
    name: 'Zero fee day',
    startsAt: '2000-01-01T00:00:00Z',
    endsAt: '2999-01-01T00:00:00Z',
    feeOverrideEgp: '0.00',
  };

  it('S3-FEE-04 - derives ACTIVE from the window and commits audit with the row', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = (await service.createPromotion(request, ACTOR, 'promo-key-1')) as {
      status: string;
    };

    expect(deps.promotions.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ACTIVE', createdByStaffId: ACTOR.actorId }),
      deps.tx,
    );
    expect(deps.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PROMOTION_CREATE' }),
      deps.tx,
    );
    expect(deps.idempotency.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'COMPLETED', responseStatus: 201 }),
      deps.tx,
    );
    expect(result.status).toBe('ACTIVE');
  });

  it('S3-FEE-04 - rejects an inverted window before writing', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    await expect(
      service.createPromotion(
        { ...request, startsAt: '2999-01-01T00:00:00Z', endsAt: '2000-01-01T00:00:00Z' },
        ACTOR,
      ),
    ).rejects.toThrow();
    expect(deps.unitOfWork.run).not.toHaveBeenCalled();
  });
});

describe('S3-FEE-05 - updatePromotion', () => {
  it('S3-FEE-05 - changes only supplied fields and audits the update', async () => {
    const deps = makeDeps();
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    const result = (await service.updatePromotion('promo-1', { status: 'ACTIVE' }, ACTOR)) as {
      status: string;
      name: string;
    };

    expect(deps.promotions.update).toHaveBeenCalledWith(
      'promo-1',
      expect.objectContaining({ status: 'ACTIVE' }),
      deps.tx,
    );
    expect(deps.promotions.update).toHaveBeenCalledWith(
      'promo-1',
      expect.not.objectContaining({ name: expect.anything() }),
      deps.tx,
    );
    expect(deps.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PROMOTION_UPDATE', entityId: 'promo-1' }),
      deps.tx,
    );
    expect(result).toMatchObject({ status: 'ACTIVE', name: 'Zero fee day' });
  });

  it('S3-FEE-05 - rejects ACTIVE outside the promotion window', async () => {
    const deps = makeDeps();
    deps.promotions.findById.mockResolvedValueOnce(
      promotion({
        startsAt: new Date('2999-01-01T00:00:00Z'),
        endsAt: new Date('3000-01-01T00:00:00Z'),
      }),
    );
    const service = new ServiceCtor(
      deps.feeRules,
      deps.promotions,
      deps.idempotency,
      deps.audit,
      deps.unitOfWork,
      deps.billers,
    );

    await expect(
      service.updatePromotion('promo-1', { status: 'ACTIVE' }, ACTOR),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
