/** Auth timing and attempt limits. One place, so code and SPEC cannot drift. */
export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const STEP_UP_TOKEN_TTL_SECONDS = 5 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_AUDIT_RETENTION_YEARS = 7;

export const LOGIN_RATE_LIMIT = { limit: 5, windowSeconds: 60 };
export const OTP_RATE_LIMIT = { limit: 10, windowSeconds: 60 };
export const STEP_UP_RATE_LIMIT = { limit: 5, windowSeconds: 60 };

/** Audit retention is a compliance date, never a TTL. */
export function authAuditRetention(occurredAt: Date): Date {
  const retentionUntil = new Date(occurredAt);
  retentionUntil.setFullYear(retentionUntil.getFullYear() + AUTH_AUDIT_RETENTION_YEARS);
  return retentionUntil;
}
