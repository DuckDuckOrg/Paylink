import type { StaffRole } from '@prisma/client';
import type { StaffRoleChange } from '../entities/staff-role-change.entity';

export interface ChangeStaffRoleInput {
  staffId: string;
  newRole: StaffRole;
  changedByStaffId: string;
  actorLabel: string;
  reason: string;
}

/**
 * The only writable role port in S2. Implementations must use the scoped
 * Postgres role and the definer function; no application role writes `role`.
 */
export abstract class StaffRoleRepository {
  abstract changeRole(input: ChangeStaffRoleInput): Promise<{ changeId: string }>;
  abstract history(staffId: string): Promise<StaffRoleChange[]>;
  abstract currentRole(staffId: string): Promise<StaffRole | null>;
}
