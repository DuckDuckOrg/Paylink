import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { decodeCursor } from '../../apps/s3-payment-orchestration/src/common/keyset-cursor';
import type {
  CreatePromotionRequestDto,
  UpdatePromotionRequestDto,
} from '../../apps/s3-payment-orchestration/src/fees-commissions/dto/fees-commissions.dto';
import { PromotionsQueryDto } from '../../apps/s3-payment-orchestration/src/fees-commissions/dto/fees-commissions.dto';
import { buildS3, promotion, uuid } from '../doubles/s3-fakes';

const query = (overrides: Partial<PromotionsQueryDto> = {}): PromotionsQueryDto =>
  Object.assign(new PromotionsQueryDto(), overrides);

const createRequest = (
  overrides: Partial<CreatePromotionRequestDto> = {},
): CreatePromotionRequestDto =>
  ({
    billerId: uuid(10),
    name: 'Save 10',
    startsAt: '2026-12-01T00:00:00.000Z',
    endsAt: '2026-12-31T23:59:59.000Z',
    feeOverrideEgp: '10.00',
    ...overrides,
  }) as CreatePromotionRequestDto;

const row = (overrides: Record<string, unknown> = {}) => promotion(overrides);

describe('S3 promotion admin endpoints', () => {
  describe('S3-FEE-03 - listPromotions', () => {
    it('S3-FEE-03 - rejects callers without ADMIN or AUDITOR role', async () => {
      const built = buildS3();
      built.actors.currentActor = { ...built.actors.currentActor, roles: ['SUPPORT'] } as any;
      await expect(built.fees.listPromotions(query())).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('S3-FEE-03 - returns a page ordered by startsAt and promotionId descending', async () => {
      const built = buildS3();
      built.promotions.rows.push(
        row({ promotionId: uuid(201), startsAt: new Date('2026-01-01T00:00:00Z') }),
        row({ promotionId: uuid(203), startsAt: new Date('2026-01-01T00:00:00Z') }),
        row({ promotionId: uuid(202), startsAt: new Date('2026-03-01T00:00:00Z') }),
      );

      const page = await built.fees.listPromotions(query({ limit: 2 }));

      expect(page.items.map((item) => item.promotionId)).toEqual([uuid(202), uuid(203)]);
      expect(page.nextCursor).toEqual(expect.any(String));
    });

    it('S3-FEE-03 - filters by billerId and stored status', async () => {
      const built = buildS3();
      built.promotions.rows.push(
        row({ billerId: uuid(10), status: 'ACTIVE' }),
        row({ promotionId: uuid(201), billerId: uuid(11), status: 'DISABLED' }),
        row({ promotionId: uuid(202), billerId: uuid(10), status: 'DISABLED' }),
      );

      const page = await built.fees.listPromotions(
        query({ billerId: uuid(10), status: 'DISABLED' }),
      );

      expect(page.items.map((item) => item.promotionId)).toEqual([uuid(202)]);
    });

    it('S3-FEE-03 - a cursor round-trips and a mis-scoped cursor is 400', async () => {
      const built = buildS3();
      const newest = row({ startsAt: new Date('2026-03-01T00:00:00Z') });
      const middle = row({
        promotionId: uuid(201),
        startsAt: new Date('2026-02-01T00:00:00Z'),
      });
      built.promotions.rows.push(newest, middle, row({ promotionId: uuid(202) }));

      const page = await built.fees.listPromotions(query({ limit: 2 }));
      expect(decodeCursor('promotions.list', page.nextCursor!)).toEqual({
        at: middle.startsAt,
        id: middle.promotionId,
      });

      const misScoped = Buffer.from(
        JSON.stringify({
          s: 'payments.search',
          t: middle.startsAt.toISOString(),
          id: middle.promotionId,
          iat: new Date().toISOString(),
        }),
      ).toString('base64url');
      await expect(built.fees.listPromotions(query({ cursor: misScoped }))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('S3-FEE-03 - the view maps feeOverrideEgp and window instants', async () => {
      const built = buildS3();
      built.promotions.rows.push(row({ feeOverrideEgp: '10.5' }));

      const [item] = (await built.fees.listPromotions(query())).items;

      expect(item).toMatchObject({
        feeOverrideEgp: '10.50',
        startsAt: '2026-01-01T00:00:00.000Z',
        endsAt: '2026-12-31T23:59:59.000Z',
        status: 'ACTIVE',
      });
    });
  });

  describe('S3-FEE-04 - createPromotion', () => {
    it('S3-FEE-04 - creates an ACTIVE promotion with the actor as createdByStaffId', async () => {
      const built = buildS3();

      const created = await built.fees.createPromotion(createRequest());

      expect(created.status).toBe('ACTIVE');
      expect(created.createdByStaffId).toBe(built.actors.currentActor.actorId);
      expect(built.promotions.rows).toHaveLength(1);
    });

    it('S3-FEE-04 - endsAt must be after startsAt', async () => {
      const built = buildS3();

      await expect(
        built.fees.createPromotion(createRequest({ startsAt: '2027-01-01T00:00:00.000Z' })),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(built.promotions.rows).toEqual([]);
    });

    it('S3-FEE-04 - the audit row commits with the promotion', async () => {
      const built = buildS3();

      await built.fees.createPromotion(createRequest(), 'idem-key-0001');

      const transaction = built.promotions.writes[0].transaction;
      expect(transaction).toBeDefined();
      expect(built.audit.transactions).toEqual([transaction]);
      expect(built.idempotencyRows.completions).toEqual([transaction]);
      expect(built.audit.entries[0]).toMatchObject({
        action: 'PROMOTION_CREATE',
        entityType: 'Promotion',
      });
    });

    it('S3-FEE-04 - an idempotent retry replays the stored 201', async () => {
      const built = buildS3();

      const first = await built.fees.createPromotion(createRequest(), 'idem-key-0002');
      const second = await built.fees.createPromotion(createRequest(), 'idem-key-0002');

      expect(second).toEqual(first);
      expect(built.promotions.rows).toHaveLength(1);
    });

    it('S3-FEE-04 - a different hash is 409 IDEMPOTENCY_KEY_REUSED', async () => {
      const built = buildS3();
      await built.fees.createPromotion(createRequest(), 'idem-key-0003');

      await expect(
        built.fees.createPromotion(createRequest({ name: 'Other' }), 'idem-key-0003'),
      ).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
      });
    });

    it('S3-FEE-04 - a missing or non-staff actor is 403', async () => {
      const built = buildS3();
      built.actors.error = new ForbiddenException('missing actor');

      await expect(built.fees.createPromotion(createRequest())).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      built.actors.error = undefined;
      built.actors.currentActor = {
        ...built.actors.currentActor,
        actorType: 'AGENT',
        roles: [],
      };
      await expect(built.fees.createPromotion(createRequest())).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(built.promotions.rows).toEqual([]);
    });
  });

  describe('S3-FEE-05 - updatePromotion', () => {
    it('S3-FEE-05 - changes only the supplied fields', async () => {
      const built = buildS3();
      const stored = row({ name: 'Original', status: 'ACTIVE', feeOverrideEgp: '5.00' });
      built.promotions.rows.push(stored);

      const updated = await built.fees.updatePromotion(stored.promotionId, {
        status: 'DISABLED',
      } as UpdatePromotionRequestDto);

      expect(updated).toMatchObject({
        name: 'Original',
        status: 'DISABLED',
        startsAt: stored.startsAt.toISOString(),
        endsAt: stored.endsAt.toISOString(),
      });
    });

    it('S3-FEE-05 - startsAt and endsAt null mean no change', async () => {
      const built = buildS3();
      const stored = row();
      built.promotions.rows.push(stored);

      const updated = await built.fees.updatePromotion(stored.promotionId, {
        startsAt: null,
        endsAt: null,
      } as UpdatePromotionRequestDto);

      expect(updated.startsAt).toBe(stored.startsAt.toISOString());
      expect(updated.endsAt).toBe(stored.endsAt.toISOString());
    });

    it('S3-FEE-05 - feeOverrideEgp null is stored as null', async () => {
      const built = buildS3();
      const stored = row({ feeOverrideEgp: '10.00' });
      built.promotions.rows.push(stored);

      const updated = await built.fees.updatePromotion(stored.promotionId, {
        feeOverrideEgp: null,
      } as UpdatePromotionRequestDto);

      expect(updated.feeOverrideEgp).toBeNull();
      expect(built.promotions.rows[0].feeOverrideEgp).toBeNull();
    });

    it('S3-FEE-05 - an empty patch is 400 and writes nothing', async () => {
      const built = buildS3();
      const stored = row();
      built.promotions.rows.push(stored);

      await expect(
        built.fees.updatePromotion(stored.promotionId, {} as UpdatePromotionRequestDto),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(built.promotions.writes).toHaveLength(0);
      expect(built.audit.entries).toHaveLength(0);
    });

    it('S3-FEE-05 - an unknown promotionId is 404', async () => {
      const built = buildS3();

      await expect(
        built.fees.updatePromotion(uuid(999), {
          status: 'DISABLED',
        } as UpdatePromotionRequestDto),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('S3-FEE-05 - the merged window must keep endsAt after startsAt', async () => {
      const built = buildS3();
      const stored = row({
        startsAt: new Date('2026-01-01T00:00:00Z'),
        endsAt: new Date('2026-02-01T00:00:00Z'),
      });
      built.promotions.rows.push(stored);

      await expect(
        built.fees.updatePromotion(stored.promotionId, {
          startsAt: '2026-03-01T00:00:00.000Z',
        } as UpdatePromotionRequestDto),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('S3-FEE-05 - a status change is stored and audited', async () => {
      const built = buildS3();
      const stored = row({ status: 'ACTIVE' });
      built.promotions.rows.push(stored);

      await built.fees.updatePromotion(stored.promotionId, {
        status: 'DISABLED',
      } as UpdatePromotionRequestDto);

      expect(built.promotions.rows[0].status).toBe('DISABLED');
      expect(built.audit.entries[0]).toMatchObject({
        action: 'PROMOTION_UPDATE',
        entityType: 'Promotion',
        entityId: stored.promotionId,
      });
      expect(built.audit.transactions[0]).toBe(built.promotions.writes[0].transaction);
    });

    it('S3-FEE-05 - a repeated identical patch converges to the same state', async () => {
      const built = buildS3();
      const stored = row({ status: 'ACTIVE' });
      built.promotions.rows.push(stored);
      const patch = { status: 'DISABLED' } as UpdatePromotionRequestDto;

      const first = await built.fees.updatePromotion(stored.promotionId, patch);
      const second = await built.fees.updatePromotion(stored.promotionId, patch);

      expect(second).toEqual(first);
      expect(built.audit.entries).toHaveLength(2);
    });
  });
});
