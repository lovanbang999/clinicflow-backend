import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { dayOf } from 'src/common/dto/fields';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { FamilyService } from 'src/modules/access/family.service';
import {
  CancelDto,
  ConsentsDto,
  MyAppointmentDto,
  MyDataRequestDto,
  NewPersonDto,
  NewTimeDto,
  ReportAllergyDto,
} from './dto/patient-area.dto';
import { MyAccountService } from './my-account.service';
import { MyAppointmentsService } from './my-appointments.service';
import { MyHomeService } from './my-home.service';
import { MyInvoicesService } from './my-invoices.service';
import { MyVisitsService } from './my-visits.service';

const page = (html: string) =>
  new StreamableFile(Buffer.from(html), { type: 'text/html; charset=utf-8' });

/** Everything a patient does alone, for themselves and for their family. */
@ApiTags('Patient area')
@ApiBearerAuth('access-token')
@RequirePermission('care.self')
@Controller('me')
export class PatientAreaController {
  constructor(
    private readonly myHome: MyHomeService,
    private readonly family: FamilyService,
    private readonly appointments: MyAppointmentsService,
    private readonly visits: MyVisitsService,
    private readonly invoices: MyInvoicesService,
    private readonly account: MyAccountService,
  ) {}

  @Get('home')
  @ApiOperation({ summary: 'What matters now' })
  home(@CurrentUser() user: Express.User) {
    return this.myHome.home(user);
  }

  // ── Family ───────────────────────────────────────────────────────────────

  @Get('people')
  @ApiOperation({ summary: 'The account holder and relatives' })
  people(@CurrentUser() user: Express.User) {
    return this.family.members(user.id);
  }

  @Post('people')
  @ApiOperation({
    summary: 'A relative. The front desk opens the record later',
  })
  addPerson(@Body() dto: NewPersonDto, @CurrentUser() user: Express.User) {
    return this.family.add(user, {
      ...dto,
      dateOfBirth: dayOf(dto.dateOfBirth),
    });
  }

  @Delete('people/:linkId')
  @ApiOperation({ summary: 'No longer looks after this person' })
  removePerson(
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.family.remove(user, linkId);
  }

  // ── Appointments ─────────────────────────────────────────────────────────

  @Get('booking-options')
  @ApiOperation({ summary: 'Doctors, their days, and services to ask for' })
  options() {
    return this.appointments.options();
  }

  @Get('appointments')
  @ApiOperation({ summary: 'To come, over, and advised by a doctor' })
  listAppointments(@CurrentUser() user: Express.User) {
    return this.appointments.list(user);
  }

  @Get('appointments/:id')
  @ApiOperation({ summary: 'One appointment' })
  appointment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.appointments.one(id, user);
  }

  @Post('appointments')
  @ApiOperation({ summary: 'With a doctor, at a free time' })
  book(@Body() dto: MyAppointmentDto, @CurrentUser() user: Express.User) {
    return this.appointments.book(dto, user);
  }

  @Patch('appointments/:id/time')
  @ApiOperation({ summary: 'Until it begins' })
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: NewTimeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.appointments.move(id, dto, user);
  }

  @Post('appointments/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Until it begins' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.appointments.cancel(id, dto, user);
  }

  @Delete('appointments/:id/services/:itemId')
  @ApiOperation({ summary: 'One service less. The last one cancels it all' })
  dropService(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.appointments.dropService(id, itemId, user);
  }

  // ── The record ───────────────────────────────────────────────────────────

  @Get('visits')
  @ApiOperation({ summary: 'Newest first' })
  listVisits(@CurrentUser() user: Express.User) {
    return this.visits.list(user);
  }

  @Get('visits/:id')
  @ApiOperation({ summary: 'What the doctor signed, and today what to do' })
  visit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.detail(id, user);
  }

  @Get('results')
  @ApiOperation({ summary: 'The newest result of every test' })
  results(@CurrentUser() user: Express.User) {
    return this.visits.results(user);
  }

  @Get('medicines')
  @ApiOperation({ summary: 'Prescriptions as courses, and allergies' })
  medicines(@CurrentUser() user: Express.User) {
    return this.visits.medicines(user);
  }

  @Post('allergies')
  @ApiOperation({ summary: 'Waits for somebody at the clinic to confirm it' })
  reportAllergy(
    @Body() dto: ReportAllergyDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.account.reportAllergy(dto, user);
  }

  // ── Money ────────────────────────────────────────────────────────────────

  @Get('invoices')
  @ApiOperation({ summary: 'Paid and owed, by visit' })
  listInvoices(@CurrentUser() user: Express.User) {
    return this.invoices.list(user);
  }

  @Get('receipts/:id/print')
  @ApiOperation({ summary: 'A receipt as a page' })
  async receipt(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return page(await this.invoices.receipt(id, user));
  }

  @Get('tax-invoices/:id/print')
  @ApiOperation({ summary: 'An electronic invoice as a page' })
  async taxInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return page(await this.invoices.taxInvoice(id, user));
  }

  // ── The account ──────────────────────────────────────────────────────────

  @Get('account')
  @ApiOperation({ summary: 'Details, consents, requests, who opened it' })
  details(@CurrentUser() user: Express.User) {
    return this.account.account(user);
  }

  @Put('consents')
  @ApiOperation({ summary: 'Every yes and no is kept' })
  consents(@Body() dto: ConsentsDto, @CurrentUser() user: Express.User) {
    return this.account.setConsents(dto, user);
  }

  @Post('data-requests')
  @ApiOperation({ summary: 'A copy, a correction, a deletion' })
  dataRequest(
    @Body() dto: MyDataRequestDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.account.askAboutData(dto, user);
  }
}
