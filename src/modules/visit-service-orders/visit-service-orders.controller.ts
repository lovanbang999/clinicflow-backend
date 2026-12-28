import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ServiceOrderStatus } from '@prisma/client';
import { CompleteServiceOrderDto } from './dto/complete-service-order.dto';
import { VisitServiceOrdersService } from './visit-service-orders.service';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('Visit Service Orders (KTV)')
@ApiBearerAuth('access-token')
@Controller('visit-service-orders')
export class VisitServiceOrdersController {
  constructor(private readonly service: VisitServiceOrdersService) {}

  @Get('worklist')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.VSO_WORKLIST_RETRIEVED,
    'Worklist fetched successfully',
  )
  @ApiOperation({
    summary: 'B3: KTV worklist — pending/in-progress service orders',
  })
  @ApiQuery({ name: 'status', required: false, enum: ServiceOrderStatus })
  getWorklist(
    @CurrentUser() user: Express.User,
    @Query('status') status?: ServiceOrderStatus,
  ) {
    return this.service.getWorklist(user, status);
  }

  @Get(':id')
  @RequirePermission('order.read')
  @ResponseMessage(
    MessageCodes.VSO_RETRIEVED,
    'Service order detail fetched successfully',
  )
  @ApiOperation({ summary: 'Get service order detail' })
  getDetail(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.service.getOrderDetail(id, user);
  }

  @Patch(':id/start')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.VSO_STARTED,
    'Service order started successfully',
  )
  @ApiOperation({ summary: 'B3: KTV starts performing a service order' })
  startOrder(@Param('id') id: string, @CurrentUser() user: Express.User) {
    return this.service.startOrder(id, user);
  }

  @Patch(':id/complete')
  @RequirePermission('result.write')
  @ResponseMessage(
    MessageCodes.VSO_COMPLETED,
    'Service order completed successfully',
  )
  @ApiOperation({
    summary: 'B3: KTV completes service order and records result',
  })
  completeOrder(
    @Param('id') id: string,
    @Body() dto: CompleteServiceOrderDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.completeOrder(id, dto, user);
  }
}
