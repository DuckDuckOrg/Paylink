import type { OtpChannel, OtpPurpose } from '../domain/otp-challenge';
import type { AuthTransaction } from './unit-of-work.port';

export interface OtpRequestedEvent {
  actorId: string;
  challengeId: string;
  purpose: OtpPurpose;
  action: string | null;
  channel: OtpChannel;
  otp: string;
  expiresAt: Date;
  /** Delivery address known at issue time (email). S6 does not look up identities. */
  recipientAddress?: string;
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
