/** Fixed-window request limit. Redis is ephemeral; an outage degrades, it never decides money. */
export abstract class RateLimiterPort {
  /** True while the caller is under `limit` hits in the current window. */
  abstract allow(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}
