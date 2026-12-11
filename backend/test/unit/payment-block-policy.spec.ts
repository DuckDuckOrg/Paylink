import { UnprocessableEntityException } from '@nestjs/common';
import { ManualBlockPort } from '../../apps/s3-payment-orchestration/src/payments/ports/manual-block.port';
import { VelocityBlockPort } from '../../apps/s3-payment-orchestration/src/payments/ports/velocity-block.port';
import { PaymentBlockPolicy } from '../../apps/s3-payment-orchestration/src/payments/payment-block-policy.service';

class FakeManualBlocks extends ManualBlockPort {
  blocked = false;
  readonly calls: string[] = [];

  async isBlocked(subjectType: 'CUSTOMER' | 'AGENT', subjectId: string): Promise<boolean> {
    this.calls.push(`${subjectType}:${subjectId}`);
    return this.blocked;
  }
}

class FakeVelocityBlocks extends VelocityBlockPort {
  blocked = false;
  readonly calls: string[] = [];

  async isBlocked(
    subjectType: 'CUSTOMER' | 'AGENT',
    subjectId: string,
    attemptId: string,
  ): Promise<boolean> {
    this.calls.push(`${subjectType}:${subjectId}:${attemptId}`);
    return this.blocked;
  }
}

const context = { subjectType: 'CUSTOMER' as const, subjectId: 'c-1', attemptId: 'a-1' };

function build() {
  const manual = new FakeManualBlocks();
  const velocity = new FakeVelocityBlocks();
  return { manual, velocity, policy: new PaymentBlockPolicy(manual, velocity) };
}

describe('S3 payment block policy - a payment checks S2 and S4', () => {
  it('passes when neither owner blocks the account', async () => {
    const { manual, velocity, policy } = build();

    await expect(policy.assertNotBlocked(context)).resolves.toBeUndefined();
    expect(manual.calls).toEqual(['CUSTOMER:c-1']);
    expect(velocity.calls).toEqual(['CUSTOMER:c-1:a-1']);
  });

  it('rejects with ACCOUNT_BLOCKED on a manual block and skips the velocity call', async () => {
    const { manual, velocity, policy } = build();
    manual.blocked = true;

    await expect(policy.assertNotBlocked(context)).rejects.toMatchObject({
      response: { code: 'ACCOUNT_BLOCKED' },
    });
    await expect(policy.assertNotBlocked(context)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(velocity.calls).toHaveLength(0);
  });

  it('rejects with ACCOUNT_BLOCKED on a velocity block', async () => {
    const { velocity, policy } = build();
    velocity.blocked = true;

    await expect(policy.assertNotBlocked(context)).rejects.toMatchObject({
      response: { code: 'ACCOUNT_BLOCKED' },
    });
  });
});
