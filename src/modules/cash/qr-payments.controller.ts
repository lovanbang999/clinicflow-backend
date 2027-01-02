import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  PaymentNoticeDto,
  QrPaymentDto,
  SettleDto,
  SimulatePaymentDto,
} from './cash.dto';
import { QrPaymentsService } from './qr-payments.service';

@ApiTags('QR payments')
@ApiBearerAuth('access-token')
@Controller()
export class QrPaymentsController {
  constructor(private readonly payments: QrPaymentsService) {}

  @Get('qr-payments/options')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Whether QR codes can be made' })
  options() {
    return this.payments.options();
  }

  @Get('qr-payments/problems')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Money that came in and has no receipt' })
  problems() {
    return this.payments.problems();
  }

  @Post('visits/:id/qr-payments')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'A QR code for some of the open lines' })
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QrPaymentDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.payments.create(id, dto, user);
  }

  @Get('qr-payments/:id')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Has the money come in?' })
  read(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.read(id);
  }

  @Post('qr-payments/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'The patient pays in another way' })
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.cancel(id);
  }

  @Post('qr-payments/:id/simulate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'As if the patient had paid. Simulator only' })
  simulate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { amount }: SimulatePaymentDto,
  ) {
    return this.payments.simulate(id, amount);
  }

  @Post('qr-payments/:id/settle')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'What was done with this money' })
  settle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { note }: SettleDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.payments.settle(id, note, user);
  }

  /** Called by the payment provider. The signature stands for the sign-in. */
  @Post('payments/notices')
  @HttpCode(HttpStatus.OK)
  @Public()
  @ApiOperation({ summary: 'Money came in' })
  receive(
    @Body() notice: PaymentNoticeDto,
    @Headers('x-timestamp') timestamp?: string,
    @Headers('x-signature') signature?: string,
  ) {
    return this.payments.receive(notice, timestamp, signature);
  }
}
