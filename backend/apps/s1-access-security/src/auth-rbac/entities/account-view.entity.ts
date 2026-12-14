import type { ActorType, Role } from './auth-principal.entity';

export type AccountStatus = 'ACTIVE' | 'BLOCKED';

/**
 * The identity facts S1 needs from Better Auth. It is a read view, never a
 * second writable copy: Better Auth's tables stay the only source.
 */
export class AccountView {
  actorId!: string;
  actorType!: ActorType;
  role!: Role | null;
  accountStatus!: AccountStatus;
  email!: string;
  phone!: string | null;
}
