import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  AdjustInvoiceDto,
  DailyInvoiceDto,
  DayQueryDto,
  ReplaceInvoiceDto,
  SingleInvoiceDto,
} from './cash.dto';
import { TaxInvoicesService } from './tax-invoices.service';

@ApiTags('Electronic invoices')
@ApiBearerAuth('access-token')
@Controller('tax-invoices')
export class TaxInvoicesController {
  constructor(private readonly service: TaxInvoicesService) {}

  @Get()
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'Invoices of one day' })
  list(@Query() query: DayQueryDto) {
    return this.service.list(query.day);
  }

  @Get(':id/document')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'A page to read and to print' })
  async page(@Param('id', ParseUUIDPipe) id: string) {
    return new StreamableFile(Buffer.from(await this.service.page(id)), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get(':id/file')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'The XML file of the provider' })
  async file(@Param('id', ParseUUIDPipe) id: string) {
    const { name, xml } = await this.service.file(id);
    return new StreamableFile(Buffer.from(xml), {
      type: 'application/xml; charset=utf-8',
      disposition: `attachment; filename="${name}.xml"`,
    });
  }

  @Post('single')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'For one patient' })
  single(@Body() dto: SingleInvoiceDto, @CurrentUser() user: Express.User) {
    return this.service.single(dto, user);
  }

  @Post('daily')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'Everybody else, once a day' })
  daily(@Body() dto: DailyInvoiceDto, @CurrentUser() user: Express.User) {
    return this.service.daily(dto.day, user);
  }

  @Post(':id/replace')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'Wrong name or tax code' })
  replace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceInvoiceDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.replace(id, dto, user);
  }

  @Post(':id/adjust')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'Money was given back afterwards' })
  adjust(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustInvoiceDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.adjust(id, dto, user);
  }
}
