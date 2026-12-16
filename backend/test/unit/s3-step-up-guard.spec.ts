import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { STEP_UP_ACTIONS } from '@paylink/platform';
import { FeesCommissionsController } from '../../apps/s3-payment-orchestration/src/fees-commissions/fees-commissions.controller';
import { PaymentsController } from '../../apps/s3-payment-orchestration/src/payments/payments.controller';
import { STEP_UP_ACTION } from '../../apps/s3-payment-orchestration/src/step-up/require-step-up.decorator';
import { StepUpGuard } from '../../apps/s3-payment-orchestration/src/step-up/step-up.guard';
import { StepUpVerificationPort } from '../../apps/s3-payment-orchestration/src/step-up/step-up-verification.port';

class FakeVerification extends StepUpVerificationPort {
  readonly calls: Array<{ token: string; action: string; actorId: string; sessionId: string }> = [];
  error?: Error;

  async verify(input: {
    token: string;
    action: string;
    actorId: string;
    sessionId: string;
  }): Promise<void> {
    this.calls.push(input);
    if (this.error) throw this.error;
  }
}

const contextFor = (headers: Record<string, string>) =>
  ({
    getHandler: () => 'handler',
    getClass: () => 'class',
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  }) as never;

const reflectorFor = (action: string | undefined) => ({ getAllAndOverride: () => action }) as never;

describe('S3 step-up guard', () => {
  it('passes unprotected routes without calling S1', async () => {
    const verification = new FakeVerification();
    const guard = new StepUpGuard(reflectorFor(undefined), verification);

    await expect(guard.canActivate(contextFor({}))).resolves.toBe(true);
    expect(verification.calls).toEqual([]);
  });

  it('rejects a missing step-up token', async () => {
    const guard = new StepUpGuard(reflectorFor('REFUND_APPROVE'), new FakeVerification());

    await expect(
      guard.canActivate(contextFor({ 'x-actor-id': 'a', 'x-session-id': 's' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects missing actor or session provenance', async () => {
    const guard = new StepUpGuard(reflectorFor('REFUND_APPROVE'), new FakeVerification());

    await expect(guard.canActivate(contextFor({ 'x-step-up-token': 't' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('verifies the exact token, action, actor and session once', async () => {
    const verification = new FakeVerification();
    const guard = new StepUpGuard(reflectorFor('REFUND_APPROVE'), verification);

    await expect(
      guard.canActivate(
        contextFor({ 'x-step-up-token': 't', 'x-actor-id': 'a', 'x-session-id': 's' }),
      ),
    ).resolves.toBe(true);
    expect(verification.calls).toEqual([
      { token: 't', action: 'REFUND_APPROVE', actorId: 'a', sessionId: 's' },
    ]);
  });

  it('propagates a rejection and does not retry', async () => {
    const verification = new FakeVerification();
    verification.error = new UnauthorizedException('consumed');
    const guard = new StepUpGuard(reflectorFor('REFUND_APPROVE'), verification);

    await expect(
      guard.canActivate(
        contextFor({ 'x-step-up-token': 't', 'x-actor-id': 'a', 'x-session-id': 's' }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(verification.calls).toHaveLength(1);
  });

  it('maps each protected S3 operation to a canonical StepUpAction', () => {
    const reflector = new Reflector();
    const routes = [
      [PaymentsController.prototype.approveRefund, 'REFUND_APPROVE'],
      [PaymentsController.prototype.rejectRefund, 'REFUND_REJECT'],
      [FeesCommissionsController.prototype.createFeeRule, 'FEE_RULE_CREATE'],
      [FeesCommissionsController.prototype.createPromotion, 'PROMOTION_CREATE'],
      [FeesCommissionsController.prototype.updatePromotion, 'PROMOTION_UPDATE'],
    ] as const;

    for (const [handler, action] of routes) {
      expect(reflector.get(STEP_UP_ACTION, handler)).toBe(action);
      expect(STEP_UP_ACTIONS).toContain(action);
    }
  });
});
