import { Injectable } from '@nestjs/common';
import type { Session, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Repository port. Services depend on this, never on Prisma directly. */
export abstract class SessionRepository {
  abstract findById(id: string): Promise<Session | null>;
  abstract findMany(args?: Prisma.SessionFindManyArgs): Promise<Session[]>;
  abstract create(data: Prisma.SessionCreateInput): Promise<Session>;
}

@Injectable()
export class PrismaSessionRepository extends SessionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<Session | null> {
    return this.prisma.session.findUnique({ where: { id: id } });
  }
  findMany(args?: Prisma.SessionFindManyArgs): Promise<Session[]> {
    return this.prisma.session.findMany(args);
  }

  create(data: Prisma.SessionCreateInput): Promise<Session> {
    return this.prisma.session.create({ data });
  }
}
