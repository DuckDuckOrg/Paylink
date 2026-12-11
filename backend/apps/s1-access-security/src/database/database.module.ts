import { Global, Module } from '@nestjs/common';
import { PlatformModule } from '@paylink/platform';
import { DATABASE_PROBE } from '@paylink/platform';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  imports: [PlatformModule],
  providers: [PrismaService, { provide: DATABASE_PROBE, useExisting: PrismaService }],
  exports: [PrismaService, DATABASE_PROBE],
})
export class DatabaseModule {}
