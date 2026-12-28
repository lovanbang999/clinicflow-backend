import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { DayOfWeek } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { OffDaysService } from 'src/modules/schedules/services/off-days.service';
import { SlotsService } from 'src/modules/schedules/services/slots.service';
import { AvailableSlotsQueryDto } from './dto/available-slots-query.dto';
import { BulkUpdateWorkingHoursDto } from './dto/bulk-update-working-hours.dto';
import { CreateBreakTimeDto } from './dto/create-break-time.dto';
import { CreateOffDayDto, PreviewOffDayDto } from './dto/create-off-day.dto';
import { CreateWorkingHoursDto } from './dto/create-working-hours.dto';
import { SlotReservationDto } from './dto/slot-reservation.dto';
import { SchedulesService } from './schedules.service';
import {
  assertMayChangeSchedule,
  mayChangeAnySchedule,
} from './utils/own-schedule.util';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('schedules')
@Controller('schedules')
@ApiBearerAuth('JWT-auth')
export class SchedulesController {
  constructor(
    private readonly schedulesService: SchedulesService,
    private readonly offDaysService: OffDaysService,
    private readonly slotsService: SlotsService,
  ) {}

  @Post('working-hours')
  @RequirePermission('schedule.manage', 'schedule.own')
  @ResponseMessage(
    MessageCodes.SCHEDULE_CREATED,
    'Working hours saved successfully',
  )
  @ApiOperation({
    summary: 'Create or update working hours',
  })
  @ApiResponse({
    status: 201,
    description: 'Working hours saved successfully',
    schema: {
      example: {
        success: true,
        statusCode: 201,
        message: 'Working hours saved successfully',
        messageCode: 'SCHEDULE.CREATE.SUCCESS',
        data: {
          id: 'uuid',
          doctorId: 'uuid',
          dayOfWeek: 'MONDAY',
          startTime: '09:00',
          endTime: '17:00',
          createdAt: '2024-12-26T10:00:00Z',
          updatedAt: '2024-12-26T10:00:00Z',
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid time format or start time after end time',
  })
  createWorkingHours(
    @CurrentUser() user: Express.User,
    @Body() dto: CreateWorkingHoursDto,
  ) {
    assertMayChangeSchedule(user, dto.doctorId);
    return this.schedulesService.createWorkingHours(dto);
  }

  @Get('working-hours/:doctorId')
  @Public()
  @ResponseMessage(
    MessageCodes.SCHEDULE_LIST_RETRIEVED,
    'Working hours retrieved successfully',
  )
  @ApiOperation({ summary: 'Get working hours for a doctor (public)' })
  @ApiResponse({
    status: 200,
    description: 'Working hours retrieved successfully',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: 'Working hours retrieved successfully',
        messageCode: 'SCHEDULE.LIST.SUCCESS',
        data: [
          {
            id: 'uuid',
            doctorId: 'uuid',
            dayOfWeek: 'MONDAY',
            startTime: '09:00',
            endTime: '17:00',
          },
        ],
      },
    },
  })
  getWorkingHours(@Param('doctorId') doctorId: string) {
    return this.schedulesService.getWorkingHours(doctorId);
  }

  @Delete('working-hours/:doctorId/:dayOfWeek')
  @RequirePermission('schedule.manage', 'schedule.own')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.SCHEDULE_DELETED,
    'Working hours deleted successfully',
  )
  @ApiOperation({
    summary: 'Delete working hours',
  })
  @ApiResponse({
    status: 200,
    description: 'Working hours deleted successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'Working hours not found',
  })
  deleteWorkingHours(
    @CurrentUser() user: Express.User,
    @Param('doctorId') doctorId: string,
    @Param('dayOfWeek') dayOfWeek: DayOfWeek,
  ) {
    assertMayChangeSchedule(user, doctorId);
    return this.schedulesService.deleteWorkingHours(doctorId, dayOfWeek);
  }

  @Post('break-times')
  @RequirePermission('schedule.manage', 'schedule.own', 'appointment.manage')
  @ResponseMessage(
    MessageCodes.SCHEDULE_CREATED,
    'Break time created successfully',
  )
  @ApiOperation({
    summary: 'Create break time',
  })
  @ApiResponse({
    status: 201,
    description: 'Break time created successfully',
    schema: {
      example: {
        success: true,
        statusCode: 201,
        message: 'Break time created successfully',
        messageCode: 'SCHEDULE.CREATE.SUCCESS',
        data: {
          id: 'uuid',
          doctorId: 'uuid',
          date: '2024-12-26',
          startTime: '12:00',
          endTime: '13:00',
          reason: 'Lunch break',
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid data or past date',
  })
  createBreakTime(
    @CurrentUser() user: Express.User,
    @Body() dto: CreateBreakTimeDto,
  ) {
    assertMayChangeSchedule(user, dto.doctorId, 'appointment.manage');
    return this.schedulesService.createBreakTime(dto);
  }

  @Get('break-times/:doctorId')
  @RequirePermission('schedule.read')
  @ResponseMessage(
    MessageCodes.SCHEDULE_LIST_RETRIEVED,
    'Break times retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get break times for a doctor',
  })
  @ApiQuery({ name: 'startDate', required: false, example: '2024-12-26' })
  @ApiQuery({ name: 'endDate', required: false, example: '2024-12-31' })
  @ApiResponse({
    status: 200,
    description: 'Break times retrieved successfully',
  })
  getBreakTimes(
    @Param('doctorId') doctorId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.schedulesService.getBreakTimes(doctorId, startDate, endDate);
  }

  @Delete('break-times/:id')
  @RequirePermission('schedule.manage', 'schedule.own', 'appointment.manage')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.SCHEDULE_DELETED,
    'Break time deleted successfully',
  )
  @ApiOperation({
    summary: 'Delete break time',
  })
  @ApiResponse({
    status: 200,
    description: 'Break time deleted successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'Break time not found',
  })
  deleteBreakTime(@CurrentUser() user: Express.User, @Param('id') id: string) {
    return this.schedulesService.deleteBreakTime(
      id,
      mayChangeAnySchedule(user, 'appointment.manage') ? undefined : user.id,
    );
  }

  @Post('off-days')
  @RequirePermission('schedule.manage', 'schedule.own')
  @ResponseMessage(
    MessageCodes.SCHEDULE_CREATED,
    'Off day created successfully',
  )
  @ApiOperation({ summary: 'Create off day' })
  @ApiResponse({
    status: 201,
    description:
      'Off day created successfully. If cancelAffected=true, affected appointments are also cancelled.',
  })
  @ApiResponse({ status: 400, description: 'Invalid data or past date' })
  @ApiResponse({ status: 409, description: 'Off day already exists' })
  createOffDay(
    @CurrentUser() user: Express.User,
    @Body() dto: CreateOffDayDto,
  ) {
    assertMayChangeSchedule(user, dto.doctorId);
    return this.offDaysService.createOffDay(dto);
  }

  @Get('off-days/preview')
  @RequirePermission('schedule.manage', 'schedule.own')
  @ResponseMessage(
    MessageCodes.SCHEDULE_LIST_RETRIEVED,
    'Preview retrieved successfully',
  )
  @ApiOperation({
    summary: 'Preview affected appointments for a potential off day.',
    description:
      'Returns all active appointments that would be affected. Does NOT create an off day.',
  })
  @ApiResponse({ status: 200, description: 'Affected appointments returned' })
  previewOffDay(
    @CurrentUser() user: Express.User,
    @Query() query: PreviewOffDayDto,
  ) {
    assertMayChangeSchedule(user, query.doctorId);
    return this.offDaysService.previewOffDay(query.doctorId, query.date);
  }

  @Get('off-days/pending')
  @RequirePermission('timeoff.approve')
  @ResponseMessage(
    MessageCodes.SCHEDULE_LIST_RETRIEVED,
    'Pending off days retrieved successfully',
  )
  @ApiOperation({ summary: 'Get all pending off days' })
  @ApiResponse({ status: 200, description: 'Pending off days list returned' })
  getPendingOffDays() {
    return this.offDaysService.getPendingOffDays();
  }

  @Post('off-days/:id/approve')
  @RequirePermission('timeoff.approve')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.SCHEDULE_UPDATED,
    'Off day request approved successfully',
  )
  @ApiOperation({ summary: 'Approve off day request' })
  @ApiResponse({ status: 200, description: 'Off day request approved' })
  approveOffDay(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.offDaysService.approveOffDay(id, user.id);
  }

  @Post('off-days/:id/reject')
  @RequirePermission('timeoff.approve')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.SCHEDULE_UPDATED,
    'Off day request rejected successfully',
  )
  @ApiOperation({ summary: 'Reject off day request' })
  @ApiResponse({ status: 200, description: 'Off day request rejected' })
  rejectOffDay(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.offDaysService.rejectOffDay(id, user.id);
  }

  @Get('off-days/:doctorId')
  @RequirePermission('schedule.read')
  @ResponseMessage(
    MessageCodes.SCHEDULE_LIST_RETRIEVED,
    'Off days retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get off days for a doctor',
  })
  @ApiQuery({ name: 'startDate', required: false, example: '2024-12-26' })
  @ApiQuery({ name: 'endDate', required: false, example: '2024-12-31' })
  @ApiResponse({
    status: 200,
    description: 'Off days retrieved successfully',
  })
  getOffDays(
    @Param('doctorId') doctorId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.offDaysService.getOffDays(doctorId, startDate, endDate);
  }

  @Delete('off-days/:doctorId/:date')
  @RequirePermission('schedule.manage', 'schedule.own')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.SCHEDULE_DELETED,
    'Off day deleted successfully',
  )
  @ApiOperation({
    summary: 'Delete off day',
  })
  @ApiResponse({
    status: 200,
    description: 'Off day deleted successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'Off day not found',
  })
  deleteOffDay(
    @CurrentUser() user: Express.User,
    @Param('doctorId') doctorId: string,
    @Param('date') date: string,
  ) {
    assertMayChangeSchedule(user, doctorId);
    return this.offDaysService.deleteOffDay(doctorId, date);
  }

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
