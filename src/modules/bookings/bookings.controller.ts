import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
import {} from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { BookingCreationService } from 'src/modules/bookings/services/booking-creation.service';
import { BookingsService } from './bookings.service';
import { CancelBookingDto } from './dto/cancel-booking.dto';
import { CreateBookingDto } from './dto/create-booking.dto';
import { CreateDirectServiceBookingDto } from './dto/create-direct-service-booking.dto';
import { FilterBookingDto } from './dto/filter-booking.dto';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('bookings')
@Controller('bookings')
@ApiBearerAuth('JWT-auth')
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly bookingCreationService: BookingCreationService,
  ) {}

  @Post('receptionist')
  @RequirePermission('appointment.manage')
  @ResponseMessage(MessageCodes.BOOKING_CREATED, 'Booking created successfully')
  @ApiOperation({
    summary: 'Create a booking as receptionist (pre-booking or walk-in)',
    description:
      'Creates a booking on behalf of a patient. Use `isPreBooked=true` with `startTime` to reserve a specific slot (pre-booking). Use `isPreBooked=false` without `startTime` for walk-in queue entry. Status is automatically CONFIRMED.',
  })
  @ApiResponse({
    status: 201,
    description: 'Booking created and confirmed successfully',
    schema: {
      example: {
        success: true,
        statusCode: 201,
        message: 'Walk-in booking created successfully',
        data: {
          id: 'uuid',
          bookingCode: 'BK-20241230-0002',
          isPreBooked: false,
          startTime: null,
          endTime: null,
          estimatedTime: null,
          status: 'CONFIRMED',
          source: 'RECEPTIONIST',
          confirmedAt: '2024-03-20T10:00:00.000Z',
        },
      },
    },
  })
  createByReceptionist(
    @Body() createBookingDto: CreateBookingDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.bookingCreationService.createByReceptionist(
      createBookingDto,
      userId,
    );
  }

  @Post('receptionist/direct-service')
  @RequirePermission('appointment.manage')
  @ResponseMessage(
    MessageCodes.BOOKING_DIRECT_SERVICE_CREATED,
    'Direct service booking created successfully',
  )
  @ApiOperation({
    summary: 'Mode B — Đặt thẳng dịch vụ (không qua tư vấn)',
    description:
      'Bệnh nhân đã biết cần xét nghiệm / khám chuyên khoa gì. ' +
      'Tạo Booking + MedicalRecord (visitStep=SERVICES_ORDERED) + LabOrder/VisitServiceOrder + Invoice LAB DRAFT trong 1 transaction. ' +
      'KHÔNG tạo CONSULTATION invoice. KHÔNG qua B2 tư vấn.',
  })
  @ApiResponse({ status: 201, description: 'Direct service booking created' })
  @ApiResponse({ status: 404, description: 'Service or Doctor not found' })
  @ApiResponse({ status: 409, description: 'Queue full for this doctor today' })
  createDirectServiceBooking(
    @Body() dto: CreateDirectServiceBookingDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.bookingCreationService.createDirectServiceBooking(dto, userId);
  }

  @Get('doctor/my-patients')
  @RequirePermission('emr.read')
  @ResponseMessage(
    MessageCodes.BOOKING_LIST_RETRIEVED,
    'Patients retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get unique patients of this doctor',
    description:
      'Returns a paginated list of unique patients who the authenticated doctor has seen, with or without an appointment.',
  })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiResponse({ status: 200, description: 'Patients retrieved successfully' })
  getMyPatients(
    @CurrentUser() user: Express.User,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '20',
  ) {
    return this.bookingsService.findMyPatients(user.id, {
      search,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
    });
  }

  @Get()
  @RequirePermission('appointment.read')
  @ResponseMessage(
    MessageCodes.BOOKING_LIST_RETRIEVED,
    'List of bookings retrieved successfully',
  )
  @ApiOperation({
    summary: 'List all bookings',
    description:
      'Retrieve a paginated list of all bookings with advanced filtering options for admin/receptionist.',
  })
  @ApiResponse({
    status: 200,
    description: 'List of bookings retrieved successfully',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        data: {
          bookings: [
            {
              id: 'uuid',
              bookingCode: 'BK-20241230-0001',
              status: 'CONFIRMED',
              patientProfile: {
                fullName: 'Alex Jones',
                patientCode: 'P-12345',
              },
              doctor: { fullName: 'Dr. Smith' },
              service: { name: 'General Checkup' },
            },
          ],
          pagination: { total: 100, page: 1, limit: 10, totalPages: 10 },
        },
      },
    },
  })
  findAll(
    @Query() filterDto: FilterBookingDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.bookingsService.findAll(filterDto, user);
  }

  @Get(':id')
  @RequirePermission('appointment.read')
  @ResponseMessage(
    MessageCodes.BOOKING_RETRIEVED,
    'Booking details retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get booking details by ID',
    description:
      'Retrieve a single booking record including full relations like patient, doctor, service, queue position, and status history.',
  })
  @ApiResponse({
    status: 200,
    description: 'Booking details retrieved',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        data: {
          id: 'uuid',
          bookingCode: 'BK-20241230-0001',
          status: 'CONFIRMED',
          statusHistory: [
            {
              oldStatus: 'PENDING',
              newStatus: 'CONFIRMED',
              changedBy: { fullName: 'Admin' },
            },
          ],
          patientProfile: { fullName: 'Alex', patientCode: 'P-12345' },
          service: { name: 'Service Name', durationMinutes: 30 },
          queueRecord: { queuePosition: 5, estimatedWaitMinutes: 15 },
        },
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Booking not found' })
  findOne(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.bookingsService.findOne(id, user);
  }

  @Post(':id/check-in')
  @RequirePermission('visit.checkin')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.QUEUE_PROMOTED,
    'Patient checked in and added to queue successfully',
  )
  @ApiOperation({
    summary: 'Check-in patient to consultation queue',
    description:
      'Marks the booking as CHECKED_IN and adds the patient to the priority queue based on their appointment time.',
  })
  @ApiResponse({
    status: 200,
    description: 'Patient checked in and added to queue',
    schema: {
      example: {
        success: true,
        message: 'QUEUE.PROMOTE.SUCCESS',
        data: {
          booking: {
            id: 'uuid',
            bookingCode: 'BK-20240101-0001',
            status: 'CHECKED_IN',
          },
          queue: {
            queuePosition: 5,
            estimatedWaitMinutes: 60,
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description:
      'Only confirmed bookings can be checked in, or already in queue',
  })
  checkIn(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.bookingsService.checkIn(id, user.id);
  }

  @Patch(':id/status')
  @RequirePermission('visit.examine', 'appointment.manage')
  @ResponseMessage(
    MessageCodes.BOOKING_UPDATED,
    'Booking status updated successfully',
  )
  @ApiOperation({
    summary: 'Update appointment status',
    description:
      'Manually update the status of an appointment. Includes validation to prevent impossible status transitions.',
  })
  @ApiResponse({
    status: 200,
    description: 'Booking status updated successfully',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: 'Booking status updated successfully',
        data: {
          id: 'uuid',
          status: 'CHECKED_IN',
          checkedInAt: '2024-03-20T11:00:00.000Z',
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid status transition (e.g. Completed -> Cancelled)',
  })
  updateStatus(
    @Param('id') bookingId: string,
    @Body() dto: UpdateBookingStatusDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.bookingsService.updateStatus(bookingId, dto, user.id, user);
  }

  @Patch(':id/start')
  @RequirePermission('visit.examine')
  @ResponseMessage(
    MessageCodes.BOOKING_UPDATED,
    'Examination started successfully',
  )
  @ApiOperation({ summary: 'Start examination' })
  startExamination(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.bookingsService.startExamination(id, user.id, user);
  }

  @Patch(':id/complete')
  @RequirePermission('visit.examine')
  @ResponseMessage(MessageCodes.BOOKING_UPDATED, 'Visit completed successfully')
  @ApiOperation({ summary: 'Complete visit' })
  completeVisit(
    @Param('id') id: string,
    @Body('doctorNotes') doctorNotes: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.bookingsService.completeVisit(id, user.id, doctorNotes, user);
  }

  @Patch(':id/no-show')
  @RequirePermission('appointment.manage', 'visit.examine')
  @ResponseMessage(
    MessageCodes.BOOKING_UPDATED,
    'Booking marked as no-show successfully',
  )
  @ApiOperation({ summary: 'Mark as no-show' })
  markNoShow(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.bookingsService.markNoShow(id, user.id, user);
  }

  @Patch(':id/cancel')
  @RequirePermission('appointment.manage', 'visit.examine')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.BOOKING_CANCELLED,
    'Booking cancelled successfully',
  )
  @ApiOperation({
    summary: 'Cancel an appointment',
    description:
      'Cancel a booking record by ID with a mandatory reason. Can be performed by the patient or staff.',
  })
  @ApiResponse({
    status: 200,
    description: 'Booking cancelled successfully',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        message: 'Booking cancelled successfully',
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Cancellation reason is required and must be detailed',
  })
  cancelBooking(
    @Param('id') id: string,
    @Body() dto: CancelBookingDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.bookingsService.cancelBooking(id, user.id, dto.reason, user);
  }

  @Delete(':id')
  @RequirePermission('appointment.manage')
  @ResponseMessage(MessageCodes.BOOKING_DELETED, 'Booking deleted successfully')
  @ApiOperation({
    summary: 'Soft-delete a booking',
    description:
      'Effectively cancels the booking record. Restricted to Administrators only.',
  })
  @ApiResponse({
    status: 200,
    description: 'Booking deleted successfully',
  })
  remove(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.bookingsService.remove(id, user.id, user);
  }

  @Get('dashboard/receptionist-stats')
  @RequirePermission('report.frontdesk')
  @ResponseMessage(
    MessageCodes.BOOKING_LIST_RETRIEVED,
    'Receptionist dashboard stats retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get receptionist dashboard stats',
    description:
      'Retrieve booking statistics (pending, confirmed, completed, cancelled) for today and trends compared to yesterday.',
  })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved successfully',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        data: {
          pending: { value: 10, trend: 15, trendDir: 'up' },
          confirmed: { value: 25, trend: 5, trendDir: 'up' },
          completed: { value: 15, trend: 10, trendDir: 'down' },
          cancelled: { value: 2, trend: 0, trendDir: 'neutral' },
        },
      },
    },
  })
  getReceptionistDashboardStats() {
    return this.bookingsService.getReceptionistDashboardStats();
  }
}
