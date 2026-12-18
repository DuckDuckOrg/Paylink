import { buildS3, paymentRow, uuid } from '../doubles/s3-fakes';

/**
 * S3-UNKNOWN-01 shares the hold/settle/release sagas with payBill. These are
 * direct tests of the extracted funds service: the same saga step names and the
 * same read-back rule after an unacknowledged ledger answer.
 */
describe('S3-UNKNOWN-01 - payment funds', () => {
  it('S3-UNKNOWN-01 - settling a held payment calls the settle step once', async () => {
    const built = buildS3();
    const payment = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3 });

    await expect(built.funds.settle(payment)).resolves.toBe(true);
    await expect(built.funds.settle(payment)).resolves.toBe(true);

    expect(built.ledger.settleCount).toBe(1);
  });

  it('S3-UNKNOWN-01 - a timeout reads the step ack instead of settling again', async () => {
    const built = buildS3();
    built.ledger.timeoutSettleAfterCommit = true;
    const payment = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3 });

    await expect(built.funds.settle(payment)).resolves.toBe(true);

    expect(built.ledger.settleCount).toBe(1);
    expect((await built.sagas.find('payment_settle', payment.paymentRef))?.status).toBe(
      'COMPLETED',
    );
  });

  it('S3-UNKNOWN-01 - releasing a held payment calls the release step once', async () => {
    const built = buildS3();
    const payment = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3 });

    await expect(built.funds.release(payment)).resolves.toBe(true);
    await expect(built.funds.release(payment)).resolves.toBe(true);

    expect(built.ledger.releaseCount).toBe(1);
  });

  it('S3-UNKNOWN-01 - readStep distinguishes DONE, UNKNOWN and absent', async () => {
    const built = buildS3();
    const unconfirmed = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3 });

    await expect(
      built.funds.readStep('payment_settle', unconfirmed.paymentRef, 'settle_funds'),
    ).resolves.toBeNull();

    const saga = await built.sagas.start('payment_settle', unconfirmed.paymentRef, [
      { step: 'settle_funds', compensation: 'reverse_settle' },
    ]);
    built.ledger.steps.set(`${saga.sagaId}:settle_funds`, { status: 'UNKNOWN' });
    await expect(
      built.funds.readStep('payment_settle', unconfirmed.paymentRef, 'settle_funds'),
    ).resolves.toEqual({ status: 'UNKNOWN' });

    const settled = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3 });
    await built.funds.settle(settled);
    await expect(
      built.funds.readStep('payment_settle', settled.paymentRef, 'settle_funds'),
    ).resolves.toMatchObject({ status: 'DONE' });
  });

  it('S3-UNKNOWN-01 - the settle step carries the payment wallet and business date', async () => {
    const built = buildS3();
    const payment = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3, walletId: uuid(20) });

    await built.funds.settle(payment);

    const command = built.ledger.commands[0];
    expect(command).toMatchObject({
      walletId: payment.walletId,
      paymentRef: payment.paymentRef,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it('S3-UNKNOWN-01 - a hold timeout with no ack stays UNKNOWN and reports unavailable', async () => {
    const built = buildS3();
    built.ledger.timeoutHoldBeforeCommit = true;
    const payment = paymentRow();

    await expect(built.funds.hold(payment)).resolves.toEqual({
      held: false,
      reason: 'S2_UNAVAILABLE',
    });

    expect((await built.sagas.find('payment_hold', payment.paymentRef))?.status).toBe('UNKNOWN');
    expect(built.ledger.releaseCount).toBe(0);
  });

  it('S3-UNKNOWN-01 - compensation uses distinct step keys (no forward-ack replay)', async () => {
    const built = buildS3();
    const payment = paymentRow({ state: 'SENTTOBILLER', stateVersion: 3, agentId: uuid(3) });
    // Two-step saga: settle completes, then a second step fails -> coordinator compensates settle.
    await (built as any).sagaCoordinator.run({
      sagaType: 'test_settle_comp',
      paymentRef: payment.paymentRef,
      steps: [
        (built.funds as any).settleStep(payment),
        {
          step: 'boom',
          execute: async () => {
            throw new Error('boom');
          },
          compensate: async () => undefined,
        },
      ],
    });

    const settleCall = built.ledger.calls.find((c) => c.operation === 'settle');
    const reverseCall = built.ledger.calls.find((c) => c.operation === 'reverse');
    expect(settleCall?.step).toBe('settle_funds');
    expect(reverseCall?.step).toBe('reverse_settle');
    expect(reverseCall?.sagaId).toBe(settleCall?.sagaId);
  });
});
