/**
 * Read-only view of block state owned by S2. S4 never writes account blocks;
 * the owning service exposes the internal status route.
 */
export abstract class AccountStatusPort {
  abstract isBlocked(subjectType: 'CUSTOMER' | 'AGENT', subjectId: string): Promise<boolean>;
}
