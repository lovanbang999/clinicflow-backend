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
import { ReasonDto } from 'src/modules/visits/dto/visit.dto';
import { LeavePeriodDto, NewLeaveDto } from './dto/appointment.dto';
import { LeavesService } from './leaves.service';

@ApiTags('Leave')
@ApiBearerAuth('access-token')
@Controller('leaves')
export class LeavesController {
  constructor(private readonly service: LeavesService) {}

  @Get()
  @RequirePermission('schedule.read')
  @ApiOperation({ summary: 'Leave of the last month and from now on' })
  list(@CurrentUser() user: Express.User) {
    return this.service.list(user);
  }

  @Get('preview')
  @RequirePermission('schedule.manage', 'schedule.own')
  @ApiOperation({ summary: 'Appointments that would have to move' })
  preview(@Query() query: LeavePeriodDto, @CurrentUser() user: Express.User) {
    return this.service.preview(query, user);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission('schedule.manage', 'schedule.own')
  @ApiOperation({ summary: 'Ask for leave. The owner needs no approval' })
  ask(@Body() dto: NewLeaveDto, @CurrentUser() user: Express.User) {
    return this.service.ask(dto, user);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('timeoff.approve')
  @ApiOperation({ summary: 'Closes the days and lists the calls' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.approve(id, user);
  }

  @Post(':id/refuse')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('timeoff.approve')
  @ApiOperation({ summary: 'With a reason' })
  refuse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.refuse(id, dto.reason, user);
  }

  @Post(':id/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('schedule.manage', 'schedule.own')
  @ApiOperation({ summary: 'The doctor comes after all' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.withdraw(id, user);
  }
}
