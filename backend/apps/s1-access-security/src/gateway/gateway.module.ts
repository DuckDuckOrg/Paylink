import { Module } from '@nestjs/common';
import { ResilientHttpClient } from '@paylink/platform';
import { GatewayController } from './gateway.controller';
import { GatewayService } from './gateway.service';

@Module({
  controllers: [GatewayController],
  providers: [
    { provide: ResilientHttpClient, useFactory: () => new ResilientHttpClient() },
    GatewayService,
  ],
})
export class GatewayModule {}
