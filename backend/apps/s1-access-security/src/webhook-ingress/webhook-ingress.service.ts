import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BillerIntakePort } from './ports/biller-intake.port';
import { BillerKeyProvider } from './ports/biller-key-provider.port';
import { SignatureVerifier } from './signature-verifier.service';
import type { TopUpNetCallbackDto } from './dto/webhook.dto';

export interface CallbackHeaders {
  signature: string;
  nonce: string;
  timestamp: string;
}

@Injectable()
export class WebhookIngressService {
  constructor(
    private readonly intake: BillerIntakePort,
    private readonly keys: BillerKeyProvider,
    private readonly verifier: SignatureVerifier,
  ) {}

  async receiveTopUpNetCallback(
    event: TopUpNetCallbackDto,
    headers: CallbackHeaders,
    rawBody?: string,
  ): Promise<{ accepted: true; eventId: string; duplicate: boolean }> {
    if (!rawBody) {
      throw new BadRequestException('raw callback body is required for signature verification');
    }

    const secret = await this.keys.webhookSecret('topupnet');
    this.verifier.verify({
      secret,
      signature: headers.signature,
      timestamp: headers.timestamp,
      nonce: headers.nonce,
      rawBody,
    });

    const result = await this.intake.intake('topupnet', {
      eventId: event.eventId,
      paymentRef: event.paymentRef,
      nonce: headers.nonce,
      occurredAt: event.occurredAt,
      payloadHash: createHash('sha256').update(rawBody).digest('hex'),
      status: event.status,
      billerReference: event.billerReference,
      amountEgp: event.amountEgp,
    });

    return { accepted: true, eventId: event.eventId, duplicate: result.duplicate };
  }
}
