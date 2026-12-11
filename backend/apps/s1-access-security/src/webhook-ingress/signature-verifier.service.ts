import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SignatureVerificationInput {
  secret: string;
  signature: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
  now?: Date;
}

/** Reject a callback older or newer than this, in either direction. */
const TOLERANCE_SECONDS = 300;

/** The provider may send Unix seconds or ISO-8601; the HMAC uses the exact header. */
function timestampSeconds(value: string): number {
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  return Math.floor(Date.parse(value) / 1000);
}

/**
 * TopUpNet signs `timestamp.nonce.rawBody` with HMAC-SHA256 and sends the
 * lowercase hex digest. Signing all three means a replay cannot keep the body
 * and swap in a fresh timestamp or nonce. Verification is constant-time and
 * rejects stale timestamps.
 */
@Injectable()
export class SignatureVerifier {
  verify(input: SignatureVerificationInput): void {
    const timestamp = timestampSeconds(input.timestamp);
    if (!Number.isFinite(timestamp) || timestamp <= 0) {
      throw new UnauthorizedException('invalid callback timestamp');
    }

    const nowSeconds = Math.floor((input.now?.getTime() ?? Date.now()) / 1000);
    if (Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) {
      throw new UnauthorizedException('callback timestamp outside the allowed window');
    }

    const expected = createHmac('sha256', input.secret)
      .update(`${input.timestamp}.${input.nonce}.${input.rawBody}`)
      .digest();
    const provided = Buffer.from(
      input.signature.startsWith('sha256=') ? input.signature.slice(7) : input.signature,
      'hex',
    );

    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      throw new UnauthorizedException('invalid callback signature');
    }
  }
}
