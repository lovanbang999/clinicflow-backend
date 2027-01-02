import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { CloseShiftDto, DayQueryDto, OpenShiftDto } from './cash.dto';
import { ShiftsService } from './shifts.service';

@ApiTags('Cash desk')
@ApiBearerAuth('access-token')
@Controller('cash-shifts')
export class ShiftsController {
  constructor(private readonly service: ShiftsService) {}

  @Get('current')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'The open shift, and what should be in the drawer' })
  current(@CurrentUser() user: Express.User) {
    return this.service.current(user);
  }

  @Get('receivers')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Who can take over the money' })
  receivers(@CurrentUser() user: Express.User) {
    return this.service.receivers(user);
  }

  @Get('receipts')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Receipts of one day' })
  receipts(@Query() query: DayQueryDto) {
    return this.service.receipts(query.day);
  }

  @Get()
  @RequirePermission('cash.receive')
  @ApiOperation({ summary: 'Shifts, newest first' })
  list() {
    return this.service.list();
  }

  @Post()
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Open a shift' })
  open(@Body() dto: OpenShiftDto, @CurrentUser() user: Express.User) {
    return this.service.open(dto, user);
  }

  @Post('current/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Count the drawer and close' })
  close(@Body() dto: CloseShiftDto, @CurrentUser() user: Express.User) {
    return this.service.close(dto, user);
  }

  @Get(':id')
  @RequirePermission('cash.receive')
  @ApiOperation({ summary: 'One shift' })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('cash.receive')
  @ApiOperation({ summary: 'The money has arrived' })
  receive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.receive(id, user);
  }
}
