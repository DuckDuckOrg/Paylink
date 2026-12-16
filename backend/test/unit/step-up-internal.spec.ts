import { jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@paylink/platform';
import { InternalStepUpController } from '../../apps/s1-access-security/src/auth-rbac/internal-step-up.controller';
import { AuthRbacService } from '../../apps/s1-access-security/src/auth-rbac/auth-rbac.service';

describe('S1-AUTH step-up internal verify contract', () => {
  it('rejects missing internal service token', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InternalStepUpController],
      providers: [
        { provide: AuthRbacService, useValue: { verifyStepUpToken: jest.fn() } },
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'internalServiceToken' ? 'secret-secret-secret' : undefined),
          },
        },
      ],
    }).compile();
    const ctrl = moduleRef.get(InternalStepUpController);
    await expect(
      ctrl.verify({ token: 't', action: 'A', actorId: 'u', sessionId: 's' }, undefined),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('rejects wrong internal service token', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InternalStepUpController],
      providers: [
        { provide: AuthRbacService, useValue: { verifyStepUpToken: jest.fn() } },
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'internalServiceToken' ? 'secret-secret-secret' : undefined),
          },
        },
      ],
    }).compile();
    const ctrl = moduleRef.get(InternalStepUpController);
    await expect(
      ctrl.verify({ token: 't', action: 'A', actorId: 'u', sessionId: 's' }, 'wrong'),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('delegates atomic verify when service token matches', async () => {
    const verifyStepUpToken = jest
      .fn()
      .mockResolvedValue({ valid: true, actorId: 'u1', sessionId: 's1', action: 'REFUND_APPROVE' });
    const moduleRef = await Test.createTestingModule({
      controllers: [InternalStepUpController],
      providers: [
        { provide: AuthRbacService, useValue: { verifyStepUpToken } },
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'internalServiceToken' ? 'secret-secret-secret' : undefined),
          },
        },
      ],
    }).compile();
    const ctrl = moduleRef.get(InternalStepUpController);
    await expect(
      ctrl.verify(
        { token: 'tok', action: 'REFUND_APPROVE', actorId: 'u1', sessionId: 's1' },
        'secret-secret-secret',
      ),
    ).resolves.toEqual({ valid: true, actorId: 'u1', sessionId: 's1', action: 'REFUND_APPROVE' });
    expect(verifyStepUpToken).toHaveBeenCalledWith({
      token: 'tok',
      action: 'REFUND_APPROVE',
      actorId: 'u1',
      sessionId: 's1',
    });
  });
});
