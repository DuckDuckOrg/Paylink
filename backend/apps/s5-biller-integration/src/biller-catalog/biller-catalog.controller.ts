import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { ActorContext } from './biller-catalog.service';
import { BillerCatalogService } from './biller-catalog.service';
import { BillersQueryDto, CreateBillerRequestDto, UpdateBillerRequestDto } from './dto/billers.dto';

@Controller()
export class BillerCatalogController {
  constructor(private readonly catalog: BillerCatalogService) {}

  @Get('billers')
  listBillers(
    @Query() query: BillersQueryDto,
    @Headers('x-actor-roles') actorRoles?: string | string[],
  ): Promise<unknown> {
    if (query.includeDisabled === true && !this.hasRole(actorRoles, 'ADMIN')) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'includeDisabled is restricted to admins.',
      });
    }
    return this.catalog.listBillers(query);
  }

  private hasRole(value: string | string[] | undefined, role: string): boolean {
    const values = Array.isArray(value) ? value : [value ?? ''];
    return values
      .flatMap((entry) => entry.split(','))
      .map((entry) => entry.trim())
      .includes(role);
  }

  @Get('billers/:billerId/services/:serviceId/fields')
  getServiceFields(
    @Param('billerId', new ParseUUIDPipe()) billerId: string,
    @Param('serviceId', new ParseUUIDPipe()) serviceId: string,
  ): Promise<unknown> {
    return this.catalog.getServiceFields(billerId, serviceId);
  }

  @Post('admin/billers')
  createBiller(
    @Body() body: CreateBillerRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-actor-id') actorId?: string,
    @Headers('x-actor-type') actorType?: string,
  ): Promise<unknown> {
    return this.catalog.createBiller(body, this.actor(actorId, actorType), idempotencyKey);
  }

  @Patch('admin/billers/:billerId')
  updateBiller(
    @Param('billerId', new ParseUUIDPipe()) billerId: string,
    @Body() body: UpdateBillerRequestDto,
    @Headers('x-actor-id') actorId?: string,
    @Headers('x-actor-type') actorType?: string,
  ): Promise<unknown> {
    return this.catalog.updateBiller(billerId, body, this.actor(actorId, actorType));
  }

  @Post('admin/billers/:billerId/disable')
  @HttpCode(HttpStatus.OK)
  disableBiller(
    @Param('billerId', new ParseUUIDPipe()) billerId: string,
    @Headers('x-actor-id') actorId?: string,
    @Headers('x-actor-type') actorType?: string,
  ): Promise<unknown> {
    return this.catalog.disableBiller(billerId, this.actor(actorId, actorType));
  }

  private actor(actorId?: string, actorType?: string): ActorContext {
    return { actorId, actorType };
  }
}
