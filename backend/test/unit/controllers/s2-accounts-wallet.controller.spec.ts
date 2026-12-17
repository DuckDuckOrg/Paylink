import { jest } from '@jest/globals';
import { NotImplementedException } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../../apps/s2-account-ledger/src/app.module';
import { PrismaService } from '../../../apps/s2-account-ledger/src/database/prisma.service';
import { AccountsWalletService } from '../../../apps/s2-account-ledger/src/account-ledger/accounts-wallet.service';
import { StepUpVerificationPort } from '../../../apps/s2-account-ledger/src/account-ledger/step-up/step-up-verification.port';
import { buildServiceHarness } from '../../harness';

const UUID = '3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11';
const notImpl = (msg: string) => new NotImplementedException(msg);

describe('F3 - AccountsWalletController', () => {
  let app: import('@nestjs/common').INestApplication;
  let svc: Record<string, jest.Mock>;
  const stepUp = { verify: jest.fn(async () => undefined) };

  beforeAll(async () => {
    process.env.SERVICE_VERSION = 'test';
    process.env.EVENTS_CONSUMER_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    svc = {
      registerCustomer: jest.fn(async () => {
        throw notImpl('customers.register');
      }),
      upgradeTier: jest.fn(async () => {
        throw notImpl('customers.upgradeTier');
      }),
      getWalletBalance: jest.fn(async () => {
        throw notImpl('wallets.balance');
      }),
      getWalletHistory: jest.fn(async () => {
        throw notImpl('wallets.history');
      }),
      topUpWallet: jest.fn(async () => {
        throw notImpl('wallets.topUp');
      }),
      blockAccount: jest.fn(async () => {
        throw notImpl('accounts.block');
      }),
      unblockAccount: jest.fn(async () => {
        throw notImpl('accounts.unblock');
      }),
    };
    const built = await buildServiceHarness({
      module: AppModule,
      prismaClass: PrismaService,
      overrides: [
        { token: AccountsWalletService, value: svc },
        { token: StepUpVerificationPort, value: stepUp },
      ],
    });
    app = built.app;
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await app.close();
  });

  it('POST /customers delegates to service', async () => {
    svc.registerCustomer.mockResolvedValueOnce({ customerId: UUID, phone: '01000000000' });
    const res = await request(app.getHttpServer()).post('/api/v1/customers').send({
      fullName: 'A B',
      nationalId: '12345678901234',
      phone: '01000000000',
      password: 'password1',
    });
    expect(res.status).toBe(201);
    expect(svc.registerCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '01000000000' }),
    );
  });
  it('POST /customers rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .send({ fullName: 'A' });
    expect(res.status).toBe(400);
  });

  it('POST /customers/:customerId/verification delegates verified actor context', async () => {
    svc.upgradeTier.mockResolvedValueOnce({ customerId: UUID, verificationTier: 'VERIFIED' });
    const res = await request(app.getHttpServer())
      .post(`/api/v1/customers/${UUID}/verification`)
      .set({
        'x-step-up-token': 'su_token',
        'x-actor-id': UUID,
        'x-session-id': 'session-1',
      })
      .send({ nationalId: '12345678901234', evidence: 'id-photo-ref' });
    expect(res.status).toBe(200);
    expect(stepUp.verify).toHaveBeenCalledWith({
      token: 'su_token',
      action: 'CUSTOMER_VERIFY',
      actorId: UUID,
      sessionId: 'session-1',
    });
    expect(svc.upgradeTier).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({ evidence: 'id-photo-ref' }),
      UUID,
    );
  });
  it('POST /customers/:customerId/verification rejects a missing step-up token', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/customers/${UUID}/verification`)
      .set({ 'x-actor-id': UUID, 'x-session-id': 'session-1' })
      .send({ nationalId: '12345678901234', evidence: 'id-photo-ref' });
    expect(res.status).toBe(401);
    expect(svc.upgradeTier).not.toHaveBeenCalled();
  });
  it('POST /customers/:customerId/verification rejects missing actor context', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/customers/${UUID}/verification`)
      .set({ 'x-step-up-token': 'su_token', 'x-session-id': 'session-1' })
      .send({ nationalId: '12345678901234', evidence: 'id-photo-ref' });
    expect(res.status).toBe(403);
    expect(svc.upgradeTier).not.toHaveBeenCalled();
  });
  it('POST /customers/:customerId/verification rejects invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/customers/${UUID}/verification`)
      .set({
        'x-step-up-token': 'su_token',
        'x-actor-id': UUID,
        'x-session-id': 'session-1',
      })
      .send({ nationalId: '1' });
    expect(res.status).toBe(400);
  });

  it('GET /wallets/:walletId delegates walletId and actor', async () => {
    svc.getWalletBalance.mockResolvedValueOnce({ walletId: UUID, balance: '0.00' });
    const res = await request(app.getHttpServer())
      .get(`/api/v1/wallets/${UUID}`)
      .set({ 'x-actor-id': UUID, 'x-actor-type': 'CUSTOMER' });
    expect(res.status).toBe(200);
    expect(svc.getWalletBalance).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({ actorId: UUID, actorType: 'CUSTOMER' }),
    );
  });

  it('GET /wallets/:walletId rejects a missing actor context', async () => {
    const res = await request(app.getHttpServer()).get(`/api/v1/wallets/${UUID}`);
    expect(res.status).toBe(401);
    expect(svc.getWalletBalance).not.toHaveBeenCalled();
  });

  it('GET /wallets/:walletId/transactions delegates walletId and query', async () => {
    svc.getWalletHistory.mockResolvedValueOnce({ items: [] });
    const res = await request(app.getHttpServer())
      .get(`/api/v1/wallets/${UUID}/transactions?limit=10`)
      .set({ 'x-actor-id': UUID, 'x-actor-type': 'CUSTOMER' });
    expect(res.status).toBe(200);
    expect(svc.getWalletHistory).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({ limit: 10 }),
      expect.objectContaining({ actorId: UUID }),
    );
  });

  it('POST /wallets/:walletId/top-ups delegates key, body and actor', async () => {
    svc.topUpWallet.mockResolvedValueOnce({ topUpId: UUID, amountEgp: '10.00' });
    const res = await request(app.getHttpServer())
      .post(`/api/v1/wallets/${UUID}/top-ups`)
      .set({
        'idempotency-key': 'key-1',
        'x-actor-id': UUID,
        'x-actor-type': 'CUSTOMER',
      })
      .send({ source: 'CARD', amountEgp: '10.00', card: { token: 'tok', last4: '1234' } });
    expect(res.status).toBe(201);
    expect(svc.topUpWallet).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({ source: 'CARD', amountEgp: '10.00' }),
      'key-1',
      expect.objectContaining({ actorId: UUID, actorType: 'CUSTOMER' }),
    );
  });
  it('POST /wallets/:walletId/top-ups rejects bad amount', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/wallets/${UUID}/top-ups`)
      .send({ source: 'CARD', amountEgp: '10.5', card: { token: 'tok', last4: '1234' } });
    expect(res.status).toBe(400);
  });

  const supportHeaders = {
    'x-step-up-token': 'su_token',
    'x-actor-id': UUID,
    'x-actor-type': 'STAFF',
    'x-actor-roles': 'SUPPORT',
    'x-session-id': 'session-1',
  };

  it('POST /accounts/:accountId/block delegates with step-up and idempotency', async () => {
    svc.blockAccount.mockResolvedValueOnce({ blockId: UUID, active: true });
    const res = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${UUID}/block`)
      .set({ ...supportHeaders, 'idempotency-key': 'key-1' })
      .send({ subjectType: 'CUSTOMER', reasonCode: 'FRAUD', reasonText: 'fraud suspected' });
    expect(res.status).toBe(201);
    expect(stepUp.verify).toHaveBeenCalledWith({
      token: 'su_token',
      action: 'ACCOUNT_BLOCK',
      actorId: UUID,
      sessionId: 'session-1',
    });
    expect(svc.blockAccount).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({
        subjectType: 'CUSTOMER',
        reasonCode: 'FRAUD',
        reasonText: 'fraud suspected',
      }),
      'key-1',
      expect.objectContaining({ actorId: UUID, actorType: 'STAFF' }),
    );
  });

  it('POST /accounts/:accountId/block requires a step-up token', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${UUID}/block`)
      .set({ 'x-actor-id': UUID, 'x-session-id': 'session-1' })
      .send({ subjectType: 'CUSTOMER', reasonCode: 'FRAUD', reasonText: 'fraud suspected' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('STEP_UP_REQUIRED');
    expect(svc.blockAccount).not.toHaveBeenCalled();
  });

  it('POST /accounts/:accountId/block rejects overlong reason fields', async () => {
    const base = {
      'x-step-up-token': 'su_token',
      'x-actor-id': UUID,
      'x-actor-type': 'STAFF',
      'x-actor-roles': 'SUPPORT',
      'x-session-id': 'session-1',
      'idempotency-key': 'key-1',
    };
    const tooLongCode = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${UUID}/block`)
      .set(base)
      .send({ subjectType: 'CUSTOMER', reasonCode: 'x'.repeat(41), reasonText: 'valid reason' });
    const tooLongText = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${UUID}/block`)
      .set(base)
      .send({ subjectType: 'CUSTOMER', reasonCode: 'FRAUD', reasonText: 'x'.repeat(256) });
    expect(tooLongCode.status).toBe(400);
    expect(tooLongText.status).toBe(400);
    expect(svc.blockAccount).not.toHaveBeenCalled();
  });

  it('POST /accounts/:accountId/unblock delegates with step-up and idempotency', async () => {
    svc.unblockAccount.mockResolvedValueOnce({ blockId: UUID, active: false });
    const res = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${UUID}/unblock`)
      .set({ ...supportHeaders, 'idempotency-key': 'key-2' })
      .send({ reasonText: 'issue resolved' });
    expect(res.status).toBe(200);
    expect(stepUp.verify).toHaveBeenCalledWith({
      token: 'su_token',
      action: 'ACCOUNT_UNBLOCK',
      actorId: UUID,
      sessionId: 'session-1',
    });
    expect(svc.unblockAccount).toHaveBeenCalledWith(
      UUID,
      expect.objectContaining({ reasonText: 'issue resolved' }),
      'key-2',
      expect.objectContaining({ actorId: UUID, actorType: 'STAFF' }),
    );
  });
});
