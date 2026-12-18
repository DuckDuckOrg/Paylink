import { Injectable } from '@nestjs/common';

export class BillerCircuitOpenError extends Error {
  constructor(billerCode: string) {
    super(`Circuit breaker open for biller ${billerCode}`);
    this.name = 'BillerCircuitOpenError';
  }
}

interface CircuitState {
  failures: number;
  openedAt?: number;
}

/**
 * Per-biller circuit breaker so an outage on one biller never blocks healthy billers.
 */
@Injectable()
export class ResilienceGuard {
  private readonly circuits = new Map<string, CircuitState>();
  private readonly failureThreshold = 5;
  private readonly cooldownMs = 15_000;

  async execute<T>(billerCode: string, work: () => Promise<T>): Promise<T> {
    const state = this.circuits.get(billerCode) ?? { failures: 0 };
    if (state.openedAt !== undefined) {
      if (Date.now() - state.openedAt < this.cooldownMs) {
        throw new BillerCircuitOpenError(billerCode);
      }
      state.openedAt = undefined;
      state.failures = 0;
    }

    try {
      const result = await work();
      state.failures = 0;
      state.openedAt = undefined;
      this.circuits.set(billerCode, state);
      return result;
    } catch (error) {
      state.failures += 1;
      if (state.failures >= this.failureThreshold) {
        state.openedAt = Date.now();
      }
      this.circuits.set(billerCode, state);
      throw error;
    }
  }
}
