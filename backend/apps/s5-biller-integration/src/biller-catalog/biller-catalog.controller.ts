import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { BillerCatalogService } from './biller-catalog.service';
import { BillersQueryDto, CreateBillerRequestDto, UpdateBillerRequestDto } from './dto/billers.dto';

@Controller()
export class BillerCatalogController {
  constructor(private readonly catalog: BillerCatalogService) {}

  @Get('billers')
  listBillers(@Query() query: BillersQueryDto): Promise<unknown> {
    return this.catalog.listBillers(query);
  }

  @Get('billers/:billerId/services/:serviceId/fields')
  getServiceFields(
    @Param('billerId') billerId: string,
    @Param('serviceId') serviceId: string,
  ): Promise<unknown> {
    return this.catalog.getServiceFields(billerId, serviceId);
  }

  @Post('admin/billers')
  createBiller(@Body() body: CreateBillerRequestDto): Promise<unknown> {
    return this.catalog.createBiller(body);
  }

  @Patch('admin/billers/:billerId')
  updateBiller(
    @Param('billerId') billerId: string,
    @Body() body: UpdateBillerRequestDto,
  ): Promise<unknown> {
    return this.catalog.updateBiller(billerId, body);
  }

  @Post('admin/billers/:billerId/disable')
  disableBiller(@Param('billerId') billerId: string): Promise<unknown> {
    return this.catalog.disableBiller(billerId);
  }
}
