import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { QueueService } from './queue.service';
import { PromoteQueueDto } from './dto/promote-queue.dto';
import { QueueFilterDto } from './dto/queue-filter.dto';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('queue')
@RequirePermission('queue.read')
@Controller('queue')
@ApiBearerAuth('JWT-auth')
export class QueueController {
  constructor(private readonly queueService: QueueService) {}

  @Get()
  @ResponseMessage(
    MessageCodes.QUEUE_LIST_RETRIEVED,
    'Queue records retrieved successfully',
  )
  @ApiOperation({ summary: 'Get all queued bookings' })
  @ApiQuery({ name: 'doctorId', required: false })
  @ApiQuery({ name: 'date', required: false })
  @ApiQuery({ name: 'timeSlot', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiResponse({
    status: 200,
    description: 'List of queued bookings',
  })
  findAll(
    @Query() filterDto: QueueFilterDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.queueService.findAll(filterDto, user);
  }

  @Get('statistics')
  @ResponseMessage(
    MessageCodes.QUEUE_STATISTICS_RETRIEVED,
    'Queue statistics retrieved successfully',
  )
  @ApiOperation({ summary: 'Get queue statistics' })
  @ApiQuery({ name: 'doctorId', required: false })
  @ApiQuery({ name: 'date', required: false })
  @ApiResponse({
    status: 200,
    description: 'Queue statistics',
    schema: {
      example: {
        totalQueued: 5,
        averageWaitTimeMinutes: 45,
        longestQueuePosition: 3,
      },
    },
  })
  getStatistics(
    @CurrentUser() user: Express.User,
    @Query('doctorId') doctorId?: string,
    @Query('date') date?: string,
  ) {
    return this.queueService.getStatistics(user, doctorId, date);
  }

  @Get('booking/:bookingId')
  @ResponseMessage(
    MessageCodes.QUEUE_RETRIEVED,
    'Queue record retrieved successfully',
  )
  @ApiOperation({ summary: 'Get queue info by booking ID' })
  @ApiResponse({
    status: 200,
    description: 'Queue record details',
  })
  @ApiResponse({
    status: 404,
    description: 'Queue record not found',
  })
  findByBookingId(
    @Param('bookingId') bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.queueService.findForUser(bookingId, user);
  }

  @Post('promote')
  @RequirePermission('queue.manage')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.QUEUE_PROMOTED,
    'Booking promoted from queue successfully',
  )
  @ApiOperation({
    summary: 'Manually promote a booking from queue',
  })
  @ApiResponse({
    status: 200,
    description: 'Booking promoted successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Cannot promote - slot still full or booking not in queue',
  })
  @ApiResponse({
    status: 404,
    description: 'Queue record not found',
  })
  promoteManually(
    @Body() promoteDto: PromoteQueueDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.queueService.promoteManually(promoteDto, userId);
  }
}
