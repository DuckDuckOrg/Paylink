import type { OtpChannel, OtpPurpose } from '../entities/otp-challenge.entity';
import type { AuthTransaction } from './unit-of-work.port';

export interface OtpRequestedEvent {
  actorId: string;
  challengeId: string;
  purpose: OtpPurpose;
  action: string | null;
  channel: OtpChannel;
  otp: string;
  expiresAt: Date;
}

/**
 * Asynchronous OTP delivery. The event is appended to S1's outbox in the same
 * transaction as the challenge, so Notification never sees a challenge that
 * rolled back and login never waits on the SMS gateway.
 */
export abstract class OtpEventPublisher {
  abstract publishOtpRequested(
    event: OtpRequestedEvent,
    transaction?: AuthTransaction,
  ): Promise<void>;
}
