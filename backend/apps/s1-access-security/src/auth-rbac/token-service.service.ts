import { Injectable } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * Cryptographic helpers for the S1 auth contract.
 *
 * OTPs are short and user-visible, so they are stored as an HMAC keyed by the
 * service secret and bound to their challenge id. Refresh and step-up tokens
 * are high-entropy opaque values, stored only as SHA-256 hashes.
 */
@Injectable()
export class TokenService {
  private readonly secret: string;

  constructor(config: ConfigService) {
    this.secret = config.get<string>('betterAuthSecret') ?? '';
  }

  generateOtp(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  hashOtp(challengeId: string, otp: string): string {
    return createHmac('sha256', this.secret).update(`${challengeId}:${otp}`).digest('hex');
  }

  matchesOtp(challengeId: string, otp: string, expectedHash: string): boolean {
    const actual = Buffer.from(this.hashOtp(challengeId, otp), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  generateRefreshToken(): string {
    return `rt_${randomBytes(32).toString('hex')}`;
  }

  generateStepUpToken(): string {
    return `su_${randomBytes(32).toString('hex')}`;
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
