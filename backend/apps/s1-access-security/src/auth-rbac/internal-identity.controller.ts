import {
  Body,
  ConflictException,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { IsIn, IsString, Length, Matches, MaxLength } from 'class-validator';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { ConfigService } from '@paylink/platform';
import { PrismaService } from '../database/prisma.service';
import { Public } from './decorators/public.decorator';

type IdentityAuthApi = {
  api: {
    signUpEmail(input: {
      body: { email: string; password: string; name: string };
    }): Promise<{ user?: { id?: string } }>;
  };
};

class ProvisionIdentityDto {
  @Matches(/^01[0-9]{9}$/)
  phone!: string;

  @IsString()
  @Length(8, 256)
  password!: string;

  @IsString()
  @Length(3, 120)
  fullName!: string;

  @IsIn(['CUSTOMER'])
  requestedActorType!: 'CUSTOMER';

  @IsString()
  @MaxLength(120)
  provisioningKey!: string;
}

/**
 * Internal identity provisioning for S2 registration. S1 owns Better Auth
 * identities; downstream services only hold the resulting actor id.
 */
@Controller('internal/identities')
export class InternalIdentityController {
  private readonly internalToken?: string;

  constructor(
    private readonly auth: AuthService<IdentityAuthApi>,
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.internalToken = config.get<string>('internalServiceToken') || undefined;
  }

  @Public()
  @Post()
  @HttpCode(200)
  async provision(
    @Body() body: ProvisionIdentityDto,
    @Headers('x-internal-service-token') token?: string,
  ): Promise<{ actorId: string; status: 'CREATED' | 'REPLAYED' }> {
    if (!this.internalToken) {
      throw new UnauthorizedException('Internal identity provisioning is not configured.');
    }
    if (!token || token !== this.internalToken) {
      throw new UnauthorizedException('Invalid internal service token.');
    }

    const email = `${body.phone}@paylink.local`;
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (!existing.provisioningKey || existing.provisioningKey !== body.provisioningKey) {
        throw new ConflictException('Account already exists for this phone number.');
      }
      return { actorId: existing.id, status: 'REPLAYED' };
    }

    try {
      const result = await this.auth.api.signUpEmail({
        body: { email, password: body.password, name: body.fullName },
      });
      const actorId = result.user?.id;
      if (!actorId) {
        throw new Error('identity provider returned no user id');
      }
      await this.prisma.user.update({
        where: { id: actorId },
        data: { provisioningKey: body.provisioningKey },
      });
      return { actorId, status: 'CREATED' };
    } catch (error) {
      // A concurrent first request may have created the same unique email.
      const raced = await this.prisma.user.findUnique({ where: { email } });
      if (raced) {
        if (!raced.provisioningKey || raced.provisioningKey !== body.provisioningKey) {
          throw new ConflictException('Account already exists for this phone number.');
        }
        return { actorId: raced.id, status: 'REPLAYED' };
      }
      throw error;
    }
  }
}
