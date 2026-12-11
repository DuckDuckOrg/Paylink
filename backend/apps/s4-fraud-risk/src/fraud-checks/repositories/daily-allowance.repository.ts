import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface ReserveAllowanceInput {
  customerId: string;
  /** Egypt-local business day of the hold, stored as a DATE. */
  businessDate: Date;
  limitRuleId: string;
  limitEgp: Prisma.Decimal;
  amountEgp: Prisma.Decimal;
  paymentRef: string;
}

/** S4 owns the daily counter. S3 never reads or writes it directly. */
@Injectable()
export abstract class DailyAllowanceRepository {
  /** Atomic reserve: one statement, no read-then-write race. */
  abstract reserve(input: ReserveAllowanceInput): Promise<boolean>;
  /** Restores the allowance of the hold's business day. Never below zero. */
  abstract release(
    customerId: string,
    businessDate: Date,
    amountEgp: Prisma.Decimal,
  ): Promise<void>;
}

@Injectable()
export class PrismaDailyAllowanceRepository extends DailyAllowanceRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async reserve(input: ReserveAllowanceInput): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ consumed_egp: Prisma.Decimal }>>(Prisma.sql`
      INSERT INTO "s4_fraud"."daily_allowance"
        ("customer_id", "business_date", "limit_rule_id", "consumed_egp", "last_payment_ref", "row_version")
      VALUES
        (${input.customerId}::uuid, ${input.businessDate}::date, ${input.limitRuleId}::uuid,
         ${input.amountEgp}, ${input.paymentRef}, 1)
      ON CONFLICT ("customer_id", "business_date") DO UPDATE
        SET "consumed_egp" = "daily_allowance"."consumed_egp" + EXCLUDED."consumed_egp",
            "limit_rule_id" = EXCLUDED."limit_rule_id",
            "last_payment_ref" = EXCLUDED."last_payment_ref",
            "row_version" = "daily_allowance"."row_version" + 1
        WHERE "daily_allowance"."consumed_egp" + EXCLUDED."consumed_egp" <= ${input.limitEgp}
      RETURNING "consumed_egp"
    `);

    return rows.length === 1;
  }

  async release(customerId: string, businessDate: Date, amountEgp: Prisma.Decimal): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "s4_fraud"."daily_allowance"
      SET "consumed_egp" = GREATEST("consumed_egp" - ${amountEgp}, 0),
          "row_version" = "row_version" + 1
      WHERE "customer_id" = ${customerId}::uuid
        AND "business_date" = ${businessDate}::date
    `);
  }
}
