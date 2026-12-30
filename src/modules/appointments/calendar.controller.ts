import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  NewAppointmentDto,
  PeriodDto,
  RescheduleDto,
} from './dto/appointment.dto';
import { CalendarService } from './calendar.service';

@ApiTags('Appointments')
@ApiBearerAuth('access-token')
@Controller('appointments')
export class CalendarController {
  constructor(private readonly service: CalendarService) {}

  @Get()
  @RequirePermission('appointment.read', 'schedule.read')
  @ApiOperation({
    summary: 'Doctors, absences and appointments between two days',
  })
  calendar(@Query() query: PeriodDto) {
    return this.service.calendar(query.from, query.to);
  }

  @Post()
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'For a patient on the phone' })
  book(@Body() dto: NewAppointmentDto, @CurrentUser() user: Express.User) {
    return this.service.book(dto, user);
  }

  @Put(':id/time')
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'Another time or another doctor' })
  reschedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RescheduleDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.reschedule(id, dto, user);
  }
}
