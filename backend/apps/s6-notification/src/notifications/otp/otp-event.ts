export const OTP_REQUESTED_EVENT = 'auth.otp.requested';
export const OTP_EVENT_SCHEMA_VERSION = 1;
export const OTP_TEMPLATE_KEY = 'auth.otp';

export interface OtpRequestedEventV1 {
  schemaVersion: 1;
  eventId: string;
  eventType: typeof OTP_REQUESTED_EVENT;
  correlationId: string;
  actorId: string;
  challengeId: string;
  purpose: 'LOGIN' | 'STEP_UP';
  action: string | null;
  channel: 'SMS' | 'PUSH';
  otp: string;
  expiresAt: string;
  /** Optional email (or other address) supplied by S1 at issue time. */
  recipientAddress?: string;
}

export type OtpEventParseResult =
  { ok: true; event: OtpRequestedEventV1 } | { ok: false; reason: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OTP = /^\d{6}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Strict v1 validation. Unknown versions and malformed payloads are rejected
 * without echoing the payload (it contains an OTP).
 */
export function parseOtpRequestedEvent(value: unknown): OtpEventParseResult {
  if (!isRecord(value)) {
    return { ok: false, reason: 'not_an_object' };
  }
  if (value.schemaVersion !== OTP_EVENT_SCHEMA_VERSION) {
    return { ok: false, reason: 'unsupported_schema_version' };
  }
  if (value.eventType !== OTP_REQUESTED_EVENT) {
    return { ok: false, reason: 'unexpected_event_type' };
  }
  for (const field of ['eventId', 'correlationId', 'actorId', 'challengeId'] as const) {
    if (typeof value[field] !== 'string' || !UUID.test(value[field])) {
      return { ok: false, reason: `invalid_${field}` };
    }
  }
  if (value.purpose !== 'LOGIN' && value.purpose !== 'STEP_UP') {
    return { ok: false, reason: 'invalid_purpose' };
  }
  if (value.action !== null && typeof value.action !== 'string') {
    return { ok: false, reason: 'invalid_action' };
  }
  if (value.channel !== 'SMS' && value.channel !== 'PUSH') {
    return { ok: false, reason: 'invalid_channel' };
  }
  if (typeof value.otp !== 'string' || !OTP.test(value.otp)) {
    return { ok: false, reason: 'invalid_otp' };
  }
  if (typeof value.expiresAt !== 'string' || !Number.isFinite(Date.parse(value.expiresAt))) {
    return { ok: false, reason: 'invalid_expires_at' };
  }
  if (
    value.recipientAddress !== undefined &&
    (typeof value.recipientAddress !== 'string' || value.recipientAddress.trim() === '')
  ) {
    return { ok: false, reason: 'invalid_recipient_address' };
  }

  return {
    ok: true,
    event: {
      schemaVersion: 1,
      eventId: value.eventId as string,
      eventType: OTP_REQUESTED_EVENT,
      correlationId: value.correlationId as string,
      actorId: value.actorId as string,
      challengeId: value.challengeId as string,
      purpose: value.purpose as 'LOGIN' | 'STEP_UP',
      action: value.action as string | null,
      channel: value.channel as 'SMS' | 'PUSH',
      otp: value.otp as string,
      expiresAt: value.expiresAt as string,
      ...(typeof value.recipientAddress === 'string'
        ? { recipientAddress: value.recipientAddress.trim() }
        : {}),
    },
  };
}

/** OTP text is rendered in memory only; it is never persisted by S6. */
export function renderOtpMessage(code: string, expiresAt: Date): string {
  return `Your PayLink verification code is ${code}. It expires at ${expiresAt.toISOString()}.`;
}
