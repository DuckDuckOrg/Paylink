/** Velocity blocks are S4's durable state; S4 also counts the attempt. */
export abstract class VelocityBlockPort {
  abstract isBlocked(
    subjectType: 'CUSTOMER' | 'AGENT',
    subjectId: string,
    attemptId: string,
  ): Promise<boolean>;
}
