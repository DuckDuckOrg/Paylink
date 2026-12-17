import type { StaffRole } from '@prisma/client';

/** Append-only record of one authorization role assignment. */
export interface StaffRoleChange {
  changeId: string;
  staffId: string;
  previousRole: StaffRole;
  newRole: StaffRole;
  changedByStaffId: string;
  reason: string;
  occurredAt: Date;
  retentionUntil: Date;
  auditId: string;
}
