import { InjectionToken } from '@nestjs/common';

/** Implemented by each service's generated Prisma client. */
export interface DatabaseProbe {
  ping(): Promise<void>;
}

export const DATABASE_PROBE: InjectionToken<DatabaseProbe> = 'DATABASE_PROBE';
