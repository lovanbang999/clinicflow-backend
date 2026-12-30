import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PricedKind } from '@prisma/client';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  MedicineChangeDto,
  MedicineQueryDto,
  NewMedicineDto,
  NewPriceDto,
  NewServiceDto,
  ServiceChangeDto,
} from './price-list.dto';
import { PriceListService } from './price-list.service';
import { PricesService } from './prices.service';

@ApiTags('Price list')
@ApiBearerAuth('access-token')
@RequirePermission('catalog.edit')
@Controller('price-list')
export class PriceListController {
  constructor(
    private readonly list: PriceListService,
    private readonly prices: PricesService,
  ) {}

  @Get('services')
  @ApiOperation({ summary: 'Every service, also those no longer offered' })
  services() {
    return this.list.services();
  }

  @Post('services')
  addService(@Body() dto: NewServiceDto) {
    return this.list.addService(dto);
  }

  @Patch('services/:id')
  @ApiOperation({ summary: 'Everything but the price' })
  changeService(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ServiceChangeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.list.changeService(id, dto, user);
  }

  @Get('medicines')
  medicines(@Query() query: MedicineQueryDto) {
    return this.list.medicines(query);
  }

  @Post('medicines')
  addMedicine(@Body() dto: NewMedicineDto) {
    return this.list.addMedicine(dto);
  }

  @Patch('medicines/:id')
  @ApiOperation({ summary: 'Everything but the price' })
  changeMedicine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MedicineChangeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.list.changeMedicine(id, dto, user);
  }

  @Get('doctors')
  @ApiOperation({ summary: 'What a consultation costs with each doctor' })
  doctors() {
    return this.list.doctors();
  }

  @Get('prices/:kind/:id')
  @ApiOperation({ summary: 'Today, before, and what is planned' })
  history(
    @Param('kind', new ParseEnumPipe(PricedKind)) kind: PricedKind,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.prices.history(kind, id);
  }

  @Post('prices')
  @ApiOperation({ summary: 'A new price, from today or a later day' })
  change(@Body() dto: NewPriceDto, @CurrentUser() user: Express.User) {
    return this.prices.change(dto, user);
  }

  @Delete('prices/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Take back a price that has not started' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.prices.cancel(id, user);
  }
}
