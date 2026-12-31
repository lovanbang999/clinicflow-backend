import {
  Body,
  Controller,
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
import { BookingsService } from './bookings.service';
import { CancelBookingDto } from './dto/cancel-booking.dto';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('bookings')
@Controller('bookings')
@ApiBearerAuth('JWT-auth')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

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
      'The booking is cancelled, over, or the patient has already arrived',
  })
  checkIn(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.bookingsService.checkIn(id, user.id);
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
}
