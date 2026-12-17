import { Injectable } from '@nestjs/common';
import type { StaffRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { StaffRoleChange } from '../entities/staff-role-change.entity';
import { ChangeStaffRoleInput, StaffRoleRepository } from '../ports/staff-role.repository';

/**
 * Uses the S2 definer function on a scoped role. The application never issues
 * `UPDATE ... SET role` or `DELETE` for a staff record.
 */
@Injectable()
export class PrismaStaffRoleRepository extends StaffRoleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  changeRole(input: ChangeStaffRoleInput): Promise<{ changeId: string }> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE "paylink_s2_role_writer"`;
      const rows = await tx.$queryRaw<Array<{ change_id: string }>>`
        SELECT "apply_staff_role_change"(
          ${input.staffId}::uuid,
          ${input.newRole}::"s2_account"."StaffRole",
          ${input.changedByStaffId}::uuid,
          ${input.actorLabel}::varchar(80),
          ${input.reason}::varchar(255)
        ) AS change_id
      `;
      return { changeId: rows[0].change_id };
    });
  }

  history(staffId: string): Promise<StaffRoleChange[]> {
    return this.prisma.staffRoleChange.findMany({
      where: { staffId },
      orderBy: { occurredAt: 'desc' },
    });
  }

  async currentRole(staffId: string): Promise<StaffRole | null> {
    const staff = await this.prisma.staffUser.findUnique({
      where: { staffId },
      select: { role: true },
    });
    return staff?.role ?? null;
  }
}
