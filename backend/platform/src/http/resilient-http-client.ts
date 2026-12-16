/**
 * HTTP client for cross-service ports: per-request timeout, bounded retries for
 * transport/5xx failures, and a circuit breaker that fails fast while a
 * dependency is down. 4xx responses are returned, never retried.
 */

export interface ResilientHttpOptions {
  timeoutMs?: number;
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  failureThreshold?: number;
  cooldownMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class CircuitOpenError extends Error {
  constructor(url: string) {
    super(`Circuit open for ${url}`);
    this.name = 'CircuitOpenError';
  }
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class ResilientHttpClient {
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private failures = 0;
  private openedAt?: number;

  constructor(options: ResilientHttpOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.retries = options.retries ?? 2;
    this.baseDelayMs = options.baseDelayMs ?? 100;
    this.maxDelayMs = options.maxDelayMs ?? 2000;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.cooldownMs = options.cooldownMs ?? 10_000;
    this.fetchImpl = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  private backoff(attempt: number): number {
    return Math.min(this.baseDelayMs * 2 ** attempt, this.maxDelayMs);
  }

  private assertClosed(url: string): void {
    if (this.openedAt === undefined) return;
    if (this.now() - this.openedAt >= this.cooldownMs) {
      this.openedAt = undefined;
      this.failures = 0;
      return;
    }
    throw new CircuitOpenError(url);
  }

  private recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openedAt = this.now();
    }
  }

  async request(url: string, init: RequestInit = {}): Promise<Response> {
    this.assertClosed(url);

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const timeout = AbortSignal.timeout(this.timeoutMs);
        const response = await this.fetchImpl(url, {
          ...init,
          signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
        });
        if (response.status >= 500) {
          lastError = new Error(`HTTP ${response.status} from ${url}`);
          if (attempt < this.retries) {
            await this.sleep(this.backoff(attempt));
            continue;
          }
          this.recordFailure();
          return response;
        }
        this.failures = 0;
        return response;
      } catch (error) {
        lastError = error;
        if (attempt < this.retries) {
          await this.sleep(this.backoff(attempt));
          continue;
        }
        this.recordFailure();
      }
    }
    throw lastError;
  }
}
