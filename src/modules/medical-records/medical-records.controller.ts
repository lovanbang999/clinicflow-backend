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

import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { CreateMedicalRecordDto } from './dto/create-medical-record.dto';
import { CreatePrescriptionDto } from './dto/create-prescription.dto';
import { OrderServicesDto } from './dto/order-services.dto';
import { SaveDiagnosisDto } from './dto/save-diagnosis.dto';
import { SaveSymptomsDto } from './dto/save-symptoms.dto';
import { CompleteSpecialistExamDto } from './dto/complete-specialist-exam.dto';
import { MedicalRecordsService } from './medical-records.service';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('Medical Records')
@ApiBearerAuth('access-token')
@Controller('medical-records')
export class MedicalRecordsController {
  constructor(private readonly medicalRecordsService: MedicalRecordsService) {}

  // LEGACY — kept for backward compatibility
  @Post()
  @RequirePermission('emr.write')
  @ResponseMessage(
    MessageCodes.MEDICAL_RECORD_UPSERTED,
    'Medical record saved successfully',
  )
  @ApiOperation({ summary: '[Legacy] Upsert Medical Record' })
  @ApiResponse({ status: 200 })
  upsertMedicalRecord(
    @Body() dto: CreateMedicalRecordDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.upsertMedicalRecord(dto, user);
  }

  // Symptoms
  @Patch(':bookingId/symptoms')
  @RequirePermission('emr.write')
  @ResponseMessage(
    MessageCodes.MEDICAL_RECORD_SYMPTOMS_SAVED,
    'Symptoms and clinical findings saved successfully',
  )
  @ApiOperation({ summary: 'Save symptoms and clinical findings' })
  saveSymptoms(
    @Param('bookingId') bookingId: string,
    @Body() dto: SaveSymptomsDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.saveSymptoms(bookingId, dto, user);
  }

  // Service Orders
  @Post(':bookingId/service-orders')
  @RequirePermission('order.create')
  @ResponseMessage(
    MessageCodes.MEDICAL_RECORD_SERVICES_ORDERED,
    'Services ordered successfully',
  )
  @ApiOperation({ summary: 'Order services/procedures for this visit' })
  orderServices(
    @Param('bookingId') bookingId: string,
    @Body() dto: OrderServicesDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.orderServices(bookingId, dto, user);
  }

  @Delete(':bookingId/service-orders/:orderId')
  @RequirePermission('order.create')
  @ResponseMessage(
    MessageCodes.MEDICAL_RECORD_SERVICE_ORDER_REMOVED,
    'Service order removed successfully',
  )
  @ApiOperation({ summary: 'Remove a service order (only if PENDING)' })
  removeServiceOrder(
    @Param('bookingId') bookingId: string,
    @Param('orderId') orderId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.removeServiceOrder(
      bookingId,
      orderId,
      user,
    );
  }

  // Results + Diagnosis
  @Get(':bookingId/results')
  @RequirePermission('emr.read')
  @ResponseMessage(
    MessageCodes.MEDICAL_RECORD_RESULTS_RETRIEVED,
    'Visit results retrieved successfully',
  )
  @ApiOperation({
    summary: 'B4: Get visit results (service orders + existing diagnosis)',
  })
  getVisitResults(
    @Param('bookingId') bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.getVisitResults(bookingId, user);
  }

  @Patch(':bookingId/diagnose')
  @RequirePermission('emr.sign')
  @ResponseMessage(
    MessageCodes.MEDICAL_RECORD_DIAGNOSIS_SAVED,
    'Diagnosis and treatment plan saved successfully',
  )
  @ApiOperation({ summary: 'Save ICD-10 diagnosis and treatment plan' })
  saveDiagnosis(
    @Param('bookingId') bookingId: string,
    @Body() dto: SaveDiagnosisDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.saveDiagnosis(bookingId, dto, user);
  }

  // Prescription
  @Post(':bookingId/prescriptions')
  @RequirePermission('prescription.write')
  @ResponseMessage(
    MessageCodes.PRESCRIPTION_SAVED,
    'Prescription saved successfully',
  )
  @ApiOperation({
    summary: 'Create/replace prescription (finalizes the visit)',
  })
  savePrescription(
    @Param('bookingId') bookingId: string,
    @Body() dto: CreatePrescriptionDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.savePrescription(bookingId, dto, user);
  }

  // B8 — Fulfill Prescription (BN mua thuốc tại phòng khám)
  @Patch(':bookingId/prescriptions/fulfill')
  @RequirePermission('prescription.dispense')
  @ResponseMessage(
    MessageCodes.PRESCRIPTION_FULFILLED,
    'Prescription marked as fulfilled successfully',
  )
  @ApiOperation({ summary: 'Mark prescription as fulfilled internally (B8)' })
  fulfillPrescription(
    @Param('bookingId') bookingId: string,
    @CurrentUser() user: Express.User,
    @Body('pharmacyInvoiceId') pharmacyInvoiceId?: string,
  ) {
    return this.medicalRecordsService.fulfillPrescription(
      bookingId,
      user,
      pharmacyInvoiceId,
    );
  }

  @Get(':bookingId/prescription')
  @RequirePermission('prescription.read')
  @ResponseMessage(
    MessageCodes.PRESCRIPTION_RETRIEVED,
    'Prescription retrieved successfully',
  )
  @ApiOperation({ summary: 'Prescription and allergies, for the pharmacy' })
  getPrescription(
    @Param('bookingId') bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.getPrescription(bookingId, user);
  }

  @Post(':bookingId/print')
  @RequirePermission(
    'emr.read',
    'prescription.read',
    'result.read',
    'care.self',
  )
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.RECORD_PRINT_LOGGED, 'Print logged')
  @ApiOperation({ summary: 'Log that a part of the record is being printed' })
  logPrint(
    @Param('bookingId') bookingId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.logPrint(bookingId, user);
  }

  // ICD-10 Search
  @Get('icd10')
  // The clinical lead looks up the diseases that have to be reported
  @RequirePermission('emr.write', 'emergency.review')
  @ResponseMessage(
    MessageCodes.ICD10_SEARCH_SUCCESS,
    'ICD-10 search completed successfully',
  )
  @ApiOperation({ summary: 'Search ICD-10 codes for autocomplete' })
  searchICD10(@Query('q') q: string) {
    return this.medicalRecordsService.searchICD10(q || '');
  }

  // Medicine Search
  @Get('medicines')
  @RequirePermission('prescription.write', 'prescription.dispense')
  @ResponseMessage(
    MessageCodes.MEDICINE_SEARCH_SUCCESS,
    'Medicine search completed successfully',
  )
  @ApiOperation({ summary: 'Search medicines for autocomplete' })
  searchMedicines(@Query('q') q: string) {
    return this.medicalRecordsService.searchMedicines(q || '');
  }

  // Patient History
  @Get('patient/:patientProfileId/history')
  @RequirePermission('emr.read')
  @ResponseMessage(
    MessageCodes.PATIENT_HISTORY_RETRIEVED,
    'Patient visit history retrieved successfully',
  )
  @ApiOperation({ summary: 'Get patient visit history with pagination' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  getPatientHistory(
    @Param('patientProfileId') patientProfileId: string,
    @CurrentUser() user: Express.User,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.medicalRecordsService.getPatientHistory(
      patientProfileId,
      page ? Number(page) : 1,
      limit ? Number(limit) : 10,
      user,
    );
  }

  // Patient self-service visits
  @Get('patient/my-visits')
  @RequirePermission('care.self')
  @ResponseMessage(
    MessageCodes.PATIENT_HISTORY_RETRIEVED,
    'Your visit history retrieved successfully',
  )
  @ApiOperation({ summary: 'Patient views their own visit history' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  getMyVisits(
    @CurrentUser() user: Express.User,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.medicalRecordsService.getMyVisits(
      user,
      page ? Number(page) : 1,
      limit ? Number(limit) : 10,
    );
  }

  // Patient visit stats
  @Get('patient/my-stats')
  @RequirePermission('care.self')
  @ResponseMessage(
    MessageCodes.PATIENT_STATS_RETRIEVED,
    'Patient visit stats retrieved successfully',
  )
  @ApiOperation({ summary: 'Patient visit stats for their dashboard' })
  getPatientStats(@CurrentUser() user: Express.User) {
    return this.medicalRecordsService.getPatientStats(user.id);
  }

  // Doctor stats
  @Get('doctor/stats')
  @RequirePermission('report.own')
  @ResponseMessage(
    MessageCodes.DOCTOR_STATS_RETRIEVED,
    'Doctor stats retrieved successfully',
  )
  @ApiOperation({ summary: 'Doctor stats for their dashboard panel' })
  getDoctorStats(@CurrentUser() user: Express.User) {
    return this.medicalRecordsService.getDoctorStats(user.id);
  }

  // B4' — Specialist Workflow
  @Patch('specialist-orders/:vsoId/start')
  @RequirePermission('emr.write')
  @ResponseMessage(
    MessageCodes.SPECIALIST_EXAM_STARTED,
    'Specialist examination started successfully',
  )
  @ApiOperation({
    summary: 'Specialist calls patient and starts examination',
  })
  startSpecialistExamination(
    @Param('vsoId') vsoId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.startSpecialistExamination(vsoId, user);
  }

  @Patch('specialist-orders/:vsoId/complete')
  @RequirePermission('emr.write')
  @ResponseMessage(
    MessageCodes.SPECIALIST_EXAM_COMPLETED,
    'Specialist examination completed successfully',
  )
  @ApiOperation({
    summary: 'Specialist records result and completes examination',
  })
  completeSpecialistExamination(
    @Param('vsoId') vsoId: string,
    @Body() dto: CompleteSpecialistExamDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.medicalRecordsService.completeSpecialistExamination(
      vsoId,
      user,
      dto,
    );
  }
}
