import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { SlotsService } from 'src/modules/schedules/services/slots.service';
import { AvailableSlotsQueryDto } from './dto/available-slots-query.dto';
import { BulkUpdateWorkingHoursDto } from './dto/bulk-update-working-hours.dto';
import { SlotReservationDto } from './dto/slot-reservation.dto';
import { SchedulesService } from './schedules.service';
import { assertMayChangeSchedule } from './utils/own-schedule.util';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('schedules')
@Controller('schedules')
@ApiBearerAuth('JWT-auth')
export class SchedulesController {
  constructor(
    private readonly schedulesService: SchedulesService,
    private readonly slotsService: SlotsService,
  ) {}

  @Get('available-slots')
  @Public()
  @ResponseMessage(
    MessageCodes.AVAILABLE_SLOTS_RETRIEVED,
    'Available slots retrieved successfully',
  )
  @ApiOperation({
    summary:
      'Get available time slots for a doctor on a specific date (public)',
    description:
      'Returns available time slots considering working hours, break times, off days, and existing bookings. Optionally excludes slots already booked by a specific patient.',
  })
  @ApiQuery({ name: 'doctorId', required: true })
  @ApiQuery({ name: 'serviceId', required: false })
  @ApiQuery({ name: 'date', required: true, example: '2024-12-26' })
  @ApiQuery({
    name: 'patientId',
    required: false,
    description: 'Patient ID to exclude their already booked slots',
  })
  @ApiResponse({
    status: 200,
    description: 'Available slots retrieved successfully',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: 'Available slots retrieved successfully',
        messageCode: 'SCHEDULE.SLOTS.SUCCESS',
        data: {
          availableSlots: ['09:00', '09:30', '10:00', '10:30'],
          total: 4,
        },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Doctor or service not found',
  })
  getAvailableSlots(@Query() queryDto: AvailableSlotsQueryDto) {
    return this.slotsService.getAvailableSlots(queryDto);
  }

  @Post('reserve-slot')
  @RequirePermission('care.self', 'appointment.manage')
  @ResponseMessage(MessageCodes.SLOT_RESERVED, 'Slot reserved successfully')
  @ApiOperation({ summary: 'Temporarily lock a time slot for 5 minutes' })
  reserveSlot(
    @CurrentUser() user: Express.User,
    @Body() dto: SlotReservationDto,
  ) {
    return this.slotsService.reserveSlot(
      dto.doctorId,
      dto.date,
      dto.startTime,
      dto.patientProfileId,
      user,
    );
  }

  @Post('release-slot')
  @RequirePermission('care.self', 'appointment.manage')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.SLOT_RELEASED, 'Slot released successfully')
  @ApiOperation({ summary: 'Release a temporarily locked time slot' })
  releaseSlot(
    @CurrentUser() user: Express.User,
    @Body() dto: SlotReservationDto,
  ) {
    return this.slotsService.releaseSlot(
      dto.doctorId,
      dto.date,
      dto.startTime,
      dto.patientProfileId,
      user,
    );
  }

  @Post('working-hours/bulk')
  @RequirePermission('schedule.manage', 'schedule.own')
  @ResponseMessage(
    MessageCodes.SCHEDULE_CREATED,
    'Bulk working hours updated successfully',
  )
  @ApiOperation({
    summary: 'Bulk create/update/delete working hours',
  })
  @ApiResponse({
    status: 200,
    description: 'Bulk working hours updated successfully',
  })
  bulkUpdateWorkingHours(
    @Body() dto: BulkUpdateWorkingHoursDto,
    @CurrentUser() user: Express.User,
  ) {
    assertMayChangeSchedule(user, dto.doctorId);
    return this.schedulesService.bulkUpdateWorkingHours(dto);
  }
}
