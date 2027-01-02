import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
  Delete,
  Get,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { CreatePrescriptionDto } from 'src/modules/medical-records/dto/create-prescription.dto';
import {
  AddendumDto,
  AnswerDto,
  ChargeDto,
  DiscountDto,
  DiscountRequestDto,
  DoctorDto,
  MedicineQuestionDto,
  MedicineStepDto,
  NotesDto,
  OpenVisitDto,
  OrdersDto,
  PriorityDto,
  QueueQueryDto,
  ReasonDto,
  ReceiptDto,
  ReferralDto,
  ReplacePrescriptionDto,
  SaveRecordDto,
  SignDto,
  TakeDto,
  VitalsDto,
} from './dto/visit.dto';
import { VisitsService } from './visits.service';

@ApiTags('Visits')
@ApiBearerAuth('access-token')
@Controller('visits')
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Get('queue')
  @RequirePermission('queue.read')
  @ApiOperation({
    summary: 'Everybody who is here, in the order they are called',
  })
  waiting(@CurrentUser() user: Express.User, @Query() query: QueueQueryDto) {
    return this.visits.waiting(user, query);
  }

  @Get('flow-config')
  @RequirePermission(
    'appointment.read',
    'order.read',
    'prescription.dispense',
    'settings.edit',
  )
  @ApiOperation({ summary: 'How visits run in this clinic' })
  flowConfig() {
    return this.visits.flowConfig();
  }

  @Post()
  @RequirePermission('visit.checkin')
  @ApiOperation({ summary: 'Open a visit without an appointment' })
  open(@Body() dto: OpenVisitDto, @CurrentUser() user: Express.User) {
    return this.visits.open(dto, user);
  }

  @Get(':id')
  @RequirePermission(
    'appointment.read',
    'emr.read',
    'invoice.read',
    'prescription.dispense',
  )
  @ApiOperation({ summary: 'One visit, with what the reader may see' })
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.detail(id, user);
  }

  @Patch(':id/priority')
  @RequirePermission('visit.checkin', 'vitals.write')
  @ApiOperation({ summary: 'Emergency, pregnancy' })
  setPriority(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PriorityDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.setPriority(id, dto, user);
  }

  @Put(':id/vitals')
  @RequirePermission('vitals.write')
  @ApiOperation({ summary: 'Vital signs' })
  saveVitals(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VitalsDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.saveVitals(id, dto, user);
  }

  @Post(':id/take')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'Call the patient in' })
  take(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TakeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.take(id, dto?.early ?? false, user);
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'Interrupt the examination' })
  pause(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.pause(id, user);
  }

  @Post(':id/missed-call')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('queue.manage', 'visit.examine')
  @ApiOperation({ summary: 'Called, and nobody came' })
  missedCall(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.missedCall(id, user);
  }

  @Post(':id/leave')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.checkin', 'visit.examine')
  @ApiOperation({ summary: 'The patient goes home early' })
  leave(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.leave(id, dto.reason, user);
  }

  @Put(':id/doctor')
  @RequirePermission('visit.checkin')
  @ApiOperation({ summary: 'Another doctor, before the examination' })
  changeDoctor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DoctorDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.changeDoctor(id, dto.doctorId, user);
  }

  @Post(':id/referrals')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.checkin', 'visit.examine')
  @ApiOperation({ summary: 'Another specialty in the same visit' })
  refer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReferralDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.refer(id, dto, user);
  }

  @Delete(':id/referrals/:doctorId')
  @RequirePermission('visit.checkin', 'visit.examine')
  @ApiOperation({ summary: 'Take a referral back' })
  withdrawReferral(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('doctorId', ParseUUIDPipe) doctorId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.withdrawReferral(id, doctorId, user);
  }

  @Put(':id/part')
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'Notes of the invited doctor, not finished yet' })
  savePart(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: NotesDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.savePart(id, dto.notes, user);
  }

  @Post(':id/finish-part')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'The invited doctor is done' })
  finishPart(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: NotesDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.finishPart(id, dto.notes, user);
  }

  @Put(':id/record')
  @RequirePermission('emr.write')
  @ApiOperation({ summary: 'The medical record, form 15/BV-01' })
  saveRecord(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveRecordDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.saveRecord(id, dto, user);
  }

  @Post(':id/orders')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('order.create')
  @ApiOperation({ summary: 'Order tests and procedures' })
  order(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrdersDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.order(id, dto.items, user);
  }

  @Post('orders/:orderId/decline')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('order.create', 'visit.checkin', 'payment.collect')
  @ApiOperation({ summary: 'The patient does not want it' })
  declineOrder(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.declineOrder(orderId, dto.reason, user);
  }

  @Post('orders/:orderId/seen')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'The doctor has read a late result' })
  seeResult(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.seeResult(orderId, user);
  }

  @Put(':id/prescription')
  @RequirePermission('prescription.write')
  @ApiOperation({ summary: 'Draft of the prescription' })
  savePrescription(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePrescriptionDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.savePrescription(id, dto, user);
  }

  @Post(':id/prescription/replace')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('prescription.write')
  @ApiOperation({ summary: 'A new prescription instead of a signed one' })
  replacePrescription(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplacePrescriptionDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.replacePrescription(id, dto, user);
  }

  @Get(':id/missing')
  @RequirePermission('emr.sign')
  @ApiOperation({ summary: 'What the record needs before signing' })
  missing(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.missing(id, user);
  }

  @Post(':id/sign')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('emr.sign')
  @ApiOperation({ summary: 'Sign and lock the record' })
  sign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SignDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.sign(id, dto.emergencyTransfer ?? false, user);
  }

  @Post(':id/addenda')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('emr.sign')
  @ApiOperation({ summary: 'Add to a signed record' })
  addAddendum(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddendumDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.addAddendum(id, dto, user);
  }

  @Patch(':id/medicine')
  @RequirePermission('prescription.dispense')
  @ApiOperation({ summary: 'Prepared, handed out, or bought elsewhere' })
  medicine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MedicineStepDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.medicine(id, dto, user);
  }

  @Post(':id/charges')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'An extra line to pay' })
  addCharge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChargeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.addCharge(id, dto, user);
  }

  @Delete(':id/charges/:chargeId')
  @RequirePermission('invoice.edit')
  @ApiOperation({ summary: 'Take off a line nobody paid' })
  dropCharge(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.dropCharge(id, chargeId, user);
  }

  @Put(':id/charges/:chargeId/discount')
  @RequirePermission('payment.collect', 'discount.approve')
  @ApiOperation({ summary: 'Discount on one line' })
  discount(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @Body() dto: DiscountDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.discount(id, chargeId, dto, user);
  }

  @Put(':id/discount')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Discount on everything but medicine' })
  discountAll(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DiscountDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.discountAll(id, dto, user);
  }

  @Post(':id/discount-requests')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Ask the owner for a larger discount' })
  askDiscount(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DiscountRequestDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.askDiscount(id, dto, user);
  }

  @Get('discount-requests/waiting')
  @RequirePermission('discount.approve')
  @ApiOperation({ summary: 'Discounts that wait for the owner' })
  discountRequests() {
    return this.visits.discountRequests();
  }

  @Post('discount-requests/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('discount.approve')
  @ApiOperation({ summary: 'The owner agrees' })
  approveDiscount(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.decideDiscount(requestId, 'APPROVED', user);
  }

  @Post('discount-requests/:requestId/refuse')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('discount.approve')
  @ApiOperation({ summary: 'The owner does not agree' })
  refuseDiscount(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.decideDiscount(requestId, 'REFUSED', user);
  }

  @Delete('discount-requests/:requestId')
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Collect without waiting for the owner' })
  dropDiscount(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.dropDiscount(requestId, user);
  }

  @Post(':id/medicine-questions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('prescription.dispense')
  @ApiOperation({
    summary: 'The pharmacy asks the doctor for another medicine',
  })
  askDoctor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MedicineQuestionDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.askDoctor(id, dto, user);
  }

  @Post(':id/medicine-questions/:questionId/answer')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('prescription.write')
  @ApiOperation({ summary: 'The doctor answers the pharmacy' })
  answerPharmacy(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: AnswerDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.answerPharmacy(id, questionId, dto.answer, user);
  }

  @Post(':id/receipts')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Take a payment' })
  pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiptDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.pay(id, dto, user);
  }

  @Post(':id/refunds')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'Give money back' })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiptDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.refund(id, dto, user);
  }

  @Post(':id/close-with-debt')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('payment.collect')
  @ApiOperation({ summary: 'The patient left without paying' })
  closeWithDebt(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.closeWithDebt(id, user);
  }

  @Get('receipts/:receiptId/print')
  @RequirePermission('invoice.read')
  @ApiOperation({ summary: 'The receipt as a page for the 80 mm printer' })
  async printReceipt(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
    @CurrentUser() user: Express.User,
  ) {
    const html = await this.visits.printReceipt(receiptId, user);
    return new StreamableFile(Buffer.from(html), {
      type: 'text/html; charset=utf-8',
    });
  }
}
