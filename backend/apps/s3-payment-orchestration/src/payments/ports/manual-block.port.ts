/** Manual blocks are S2's durable state; S3 only asks. */
export abstract class ManualBlockPort {
  abstract isBlocked(subjectType: 'CUSTOMER' | 'AGENT', subjectId: string): Promise<boolean>;
}
