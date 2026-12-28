import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from '@nestjs/swagger';
import { LabOrdersService } from './lab-orders.service';
import { CreateLabOrderDto } from './dto/create-lab-order.dto';
import { UploadLabResultDto } from './dto/upload-lab-result.dto';
import { LabOrderStatus } from '@prisma/client';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('lab-orders')
@Controller('lab-orders')
@ApiBearerAuth('JWT-auth')
export class LabOrdersController {
  constructor(private readonly labOrdersService: LabOrdersService) {}

  @Post()
  @RequirePermission('order.create')
  @ResponseMessage(
    MessageCodes.LAB_ORDER_CREATED,
    'Lab order created successfully',
  )
  @ApiOperation({ summary: 'Create a new lab order' })
  @ApiResponse({ status: 201, description: 'Lab order created successfully' })
  createLabOrder(
    @CurrentUser() user: Express.User,
    @Body() createLabOrderDto: CreateLabOrderDto,
  ) {
    return this.labOrdersService.createOrder(user, createLabOrderDto);
  }

  @Get('booking/:id')
  @RequirePermission('order.read', 'care.self')
  @ResponseMessage(
    MessageCodes.LAB_ORDERS_RETRIEVED,
    'Lab orders list retrieved successfully',
  )
  @ApiOperation({ summary: 'Get lab orders for a specific booking' })
  getLabOrdersByBooking(
    @Param('id') bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.labOrdersService.getOrdersByBooking(bookingId, user);
  }

  @Get('pending')
  @RequirePermission('order.read')
  @ResponseMessage(
    MessageCodes.LAB_ORDERS_RETRIEVED,
    'Pending lab orders retrieved successfully',
  )
  @ApiOperation({ summary: 'Get all PENDING lab orders (chưa thu tiền)' })
  getPendingOrders(@CurrentUser() user: Express.User) {
    return this.labOrdersService.getPendingOrders(user);
  }

  @Get('pending-ready')
  @RequirePermission('order.read')
  @ResponseMessage(
    MessageCodes.LAB_ORDERS_RETRIEVED,
    'Ready to perform lab orders retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get PAID lab orders (READY TO PERFORM) — for lab technicians',
  })
  getReadyToPerformOrders(@CurrentUser() user: Express.User) {
    return this.labOrdersService.getReadyToPerformOrders(user);
  }

  @Get('technician/stats')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.LAB_ORDERS_RETRIEVED,
    'Technician stats retrieved successfully',
  )
  @ApiOperation({ summary: 'Get daily stats for technician dashboard' })
  getTechnicianStats() {
    return this.labOrdersService.getTechnicianStats();
  }

  @Get('technician/history')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.LAB_ORDERS_RETRIEVED,
    'Technician history retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get history of completed lab orders for technician',
  })
  getTechnicianHistory(
    @CurrentUser() user: Express.User,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('categoryId') categoryId?: string,
    @Query('labFormType') labFormType?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.labOrdersService.getTechnicianHistory(user, {
      startDate,
      endDate,
      categoryId,
      labFormType,
      search,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get(':id')
  @RequirePermission('order.read', 'care.self')
  @ResponseMessage(
    MessageCodes.LAB_ORDER_RETRIEVED,
    'Lab order details retrieved successfully',
  )
  @ApiOperation({ summary: 'Get a single lab order by ID' })
  getLabOrderById(
    @CurrentUser() user: Express.User,
    @Param('id') labOrderId: string,
  ) {
    return this.labOrdersService.getOrderById(labOrderId, user);
  }

  @Get('booking/:id/pending-unbilled')
  @RequirePermission('order.read')
  @ResponseMessage(
    MessageCodes.LAB_ORDERS_RETRIEVED,
    'Pending unbilled lab orders retrieved successfully',
  )
  @ApiOperation({
    summary:
      'Get PENDING lab orders for a booking not yet added to any invoice',
  })
  getPendingUnbilledOrders(
    @Param('id') bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.labOrdersService.getPendingUnbilledOrders(bookingId, user);
  }

  @Patch(':id/result')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.LAB_ORDER_RESULT_SAVED,
    'Lab order result saved successfully',
  )
  @ApiOperation({ summary: 'Add or update the lab result for an order' })
  @ApiResponse({ status: 200, description: 'Lab result saved successfully' })
  addResult(
    @CurrentUser() user: Express.User,
    @Param('id') labOrderId: string,
    @Body() dto: UploadLabResultDto,
  ) {
    return this.labOrdersService.addResult(user, labOrderId, dto);
  }

  @Delete(':id')
  @RequirePermission('order.create')
  @ResponseMessage(
    MessageCodes.LAB_ORDER_DELETED,
    'Lab order deleted successfully',
  )
  @ApiOperation({ summary: 'Delete a pending lab order' })
  deleteOrder(
    @CurrentUser() user: Express.User,
    @Param('id') labOrderId: string,
  ) {
    return this.labOrdersService.deleteOrder(user, labOrderId);
  }

  @Patch(':id/status')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.LAB_ORDER_STATUS_UPDATED,
    'Lab order status updated successfully',
  )
  @ApiOperation({ summary: 'Update the lab order status (e.g. IN_PROGRESS)' })
  @ApiResponse({ status: 200, description: 'Lab order status updated' })
  updateStatus(
    @Param('id') labOrderId: string,
    @Body('status') status: LabOrderStatus,
    @CurrentUser() user: Express.User,
  ) {
    return this.labOrdersService.updateStatus(labOrderId, status, user);
  }
}
