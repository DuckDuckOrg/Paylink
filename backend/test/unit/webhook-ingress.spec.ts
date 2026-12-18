import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { WebhookIngressService } from '../../apps/s1-access-security/src/webhook-ingress/webhook-ingress.service';
import { SignatureVerifier } from '../../apps/s1-access-security/src/webhook-ingress/signature-verifier.service';
import { BillerKeyProvider } from '../../apps/s1-access-security/src/webhook-ingress/ports/biller-key-provider.port';
import {
  BillerIntakeEnvelope,
  BillerIntakePort,
} from '../../apps/s1-access-security/src/webhook-ingress/ports/biller-intake.port';
import type { TopUpNetCallbackDto } from '../../apps/s1-access-security/src/webhook-ingress/dto/webhook.dto';

class FakeBillerKeys extends BillerKeyProvider {
  async webhookSecret(): Promise<string> {
    return 's3cret';
  }
}

class FakeBillerIntake extends BillerIntakePort {
  readonly rows: BillerIntakeEnvelope[] = [];

  async intake(
    _billerCode: string,
    envelope: BillerIntakeEnvelope,
  ): Promise<{ duplicate: boolean }> {
    if (this.rows.some((row) => row.eventId === envelope.eventId)) {
      return { duplicate: true };
    }
    this.rows.push(envelope);
    return { duplicate: false };
  }
}

const event: TopUpNetCallbackDto = {
  eventId: 'evt-1',
  paymentRef: 'PL-1',
  status: 'SUCCESS',
  billerReference: 'B-1',
  amountEgp: '100.00',
  occurredAt: '2026-12-11T08:00:00.000Z',
};

const timestamp = String(Math.floor(Date.now() / 1000));
const nonce = 'n-1';
const rawBody = JSON.stringify(event);

const sign = (secret: string, at = timestamp, n = nonce, body = rawBody) =>
  createHmac('sha256', secret).update(`${at}.${n}.${body}`).digest('hex');

function build() {
  const intake = new FakeBillerIntake();
  const service = new WebhookIngressService(intake, new FakeBillerKeys(), new SignatureVerifier());
  return { intake, service };
}

describe('S1-HOOK-01 - TopUpNet callback is verified and handed to S5', () => {
  it('verifies a correctly signed callback and forwards the envelope once', async () => {
    const { intake, service } = build();

    await expect(
      service.receiveTopUpNetCallback(
        event,
        { signature: sign('s3cret'), nonce, timestamp },
        rawBody,
      ),
    ).resolves.toEqual({ accepted: true, eventId: 'evt-1', duplicate: false });
    expect(intake.rows).toHaveLength(1);
    expect(intake.rows[0].paymentRef).toBe('PL-1');
    expect(intake.rows[0].nonce).toBe(nonce);
    expect(intake.rows[0].payloadHash).toHaveLength(64);
  });

  it('Hard Case 6 - returns success without a second intake when the provider event id repeats', async () => {
    const { intake, service } = build();
    const headers = { signature: sign('s3cret'), nonce, timestamp };

    await service.receiveTopUpNetCallback(event, headers, rawBody);
    await expect(service.receiveTopUpNetCallback(event, headers, rawBody)).resolves.toEqual({
      accepted: true,
      eventId: 'evt-1',
      duplicate: true,
    });
    expect(intake.rows).toHaveLength(1);
  });

  it('rejects a body signed with another secret before any intake', async () => {
    const { intake, service } = build();

    await expect(
      service.receiveTopUpNetCallback(
        event,
        { signature: sign('wrong'), nonce, timestamp },
        rawBody,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(intake.rows).toHaveLength(0);
  });

  it('rejects a replayed callback outside the timestamp window', () => {
    const verifier = new SignatureVerifier();
    const stale = String(Math.floor(Date.now() / 1000) - 3600);

    expect(() =>
      verifier.verify({
        secret: 's3cret',
        signature: sign('s3cret', stale),
        timestamp: stale,
        nonce,
        rawBody,
      }),
    ).toThrow(UnauthorizedException);
  });

  it('rejects a callback with no raw body to verify', async () => {
    const { service } = build();

    await expect(
      service.receiveTopUpNetCallback(
        event,
        { signature: sign('s3cret'), nonce, timestamp },
        undefined,
      ),
    ).rejects.toThrow('raw callback body is required');
  });
});
