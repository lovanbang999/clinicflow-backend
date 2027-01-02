import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { ReasonDto } from 'src/modules/visits/dto/visit.dto';
import {
  CountBatchDto,
  HoldBatchDto,
  RecallCallDto,
  ReceiveBatchDto,
} from './stock.dto';
import { StockService } from './stock.service';

@ApiTags('Pharmacy')
@ApiBearerAuth('access-token')
@Controller('stock')
export class StockController {
  constructor(private readonly service: StockService) {}

  @Get()
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'Every medicine with its batches' })
  list() {
    return this.service.list();
  }

  @Post('batches')
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'A delivery' })
  receive(@Body() dto: ReceiveBatchDto, @CurrentUser() user: Express.User) {
    return this.service.receive(dto, user);
  }

  @Get('batches/:id')
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'One batch, its movements and who received it' })
  recipients(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.recipients(id);
  }

  @Post('batches/:id/count')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'Counted by hand' })
  count(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CountBatchDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.count(id, dto, user);
  }

  @Post('batches/:id/write-off')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'Out of date or broken' })
  writeOff(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.writeOff(id, dto.reason, user);
  }

  @Post('batches/:id/hold')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'Recalled: nobody hands it out' })
  hold(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HoldBatchDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.hold(id, dto, user);
  }

  @Post('batches/:id/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'The recall was taken back' })
  release(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.release(id, dto.reason, user);
  }

  @Post('batches/:id/calls')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('stock.manage')
  @ApiOperation({ summary: 'A patient was called about a recall' })
  called(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecallCallDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.called(id, dto, user);
  }
}
