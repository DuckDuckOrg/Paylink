export abstract class VelocityCounter {
  /**
   * Counts one new attempt in the rolling window. An idempotent retry of the
   * same attempt id returns 0 and is not counted again; a Redis outage also
   * returns 0, so the check degrades instead of blocking payments.
   */
  abstract hit(subjectKey: string, attemptId: string, windowSeconds: number): Promise<number>;
}
