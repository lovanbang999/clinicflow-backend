import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  AcknowledgeDto,
  CalledDto,
  EndObservationDto,
  ExplainDto,
  ProcedureDto,
  RedoOrderDto,
  ResultDto,
  SendOutDto,
} from './dto/order-work.dto';
import { OrderWorkService } from './order-work.service';

@ApiTags('Orders')
@ApiBearerAuth('access-token')
@Controller('orders/:orderId')
export class OrderWorkController {
  constructor(private readonly work: OrderWorkService) {}

  @Post('sample')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'A sample was taken: gives it a code' })
  takeSample(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.takeSample(orderId, user);
  }

  @Post('start')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'The patient is in the room' })
  start(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.start(orderId, user);
  }

  @Post('send-out')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'To another laboratory' })
  sendOut(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: SendOutDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.sendOut(orderId, dto, user);
  }

  @Put('result')
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'Numbers, text or pictures' })
  saveResult(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ResultDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.saveResult(orderId, dto, user);
  }

  @Post('approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'The doctor receives the result' })
  approve(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.approve(orderId, user);
  }

  @Post('redo')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('result.write')
  @ApiOperation({ summary: 'Back to be done again, free of charge' })
  redo(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: RedoOrderDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.redo(orderId, dto, user);
  }

  @Post('called')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('result.write', 'procedure.do')
  @ApiOperation({ summary: 'The doctor was called about a dangerous result' })
  called(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CalledDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.called(orderId, dto, user);
  }

  @Post('acknowledge')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.examine', 'emr.read.all')
  @ApiOperation({ summary: 'The doctor knows about a dangerous result' })
  acknowledge(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: AcknowledgeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.acknowledge(orderId, dto, user);
  }

  @Post('procedure')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('procedure.do')
  @ApiOperation({ summary: 'An injection, a dressing: what was done' })
  doProcedure(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ProcedureDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.doProcedure(orderId, dto, user);
  }

  @Post('observation-end')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('procedure.do')
  @ApiOperation({ summary: 'The patient may go on, or had a reaction' })
  endObservation(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: EndObservationDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.endObservation(orderId, dto, user);
  }

  @Put('explanation')
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'What the result means, in words for the patient' })
  explain(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ExplainDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.work.explain(orderId, dto.explanation, user);
  }
}
