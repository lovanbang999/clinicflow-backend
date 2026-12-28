import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  HttpStatus,
  HttpCode,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { AdminPatientsService } from './admin-patients.service';
import { AdminCreatePatientDto } from './dto/create-patient.dto';
import { AdminUpdatePatientDto } from './dto/update-patient.dto';
import { PatientSearchQueryDto } from './dto/patient-query.dto';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { withoutHealthFields } from 'src/common/permissions/health-fields';
import { hasPermission } from 'src/common/permissions/permissions';
import { AuditService } from 'src/modules/access/audit.service';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('admin - patients')
@ApiBearerAuth('JWT-auth')
@Controller('admin/patients')
export class AdminPatientsController {
  constructor(
    private readonly patientsService: AdminPatientsService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * POST /admin/patients
   * Create a new patient record.
   */
  @Post()
  @RequirePermission('patient.edit')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage(MessageCodes.PATIENT_CREATED, 'Patient created successfully')
  @ApiOperation({
    summary: 'Create a new patient record',
    description:
      'Creates a new user with role PATIENT and an associated PatientProfile in a single transaction. ' +
      'The account is set as active and verified immediately. ' +
      'A default password (Patient@123) is assigned — the patient should change it on first login.',
  })
  @ApiResponse({ status: 201, description: 'Patient created successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation error — invalid request body',
  })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  @ApiResponse({
    status: 409,
    description: 'Conflict — email or phone already exists',
  })
  create(
    @Body() dto: AdminCreatePatientDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.patientsService.create(withoutHealthFields(user, dto));
  }

  /**
   * GET /admin/patients
   * Paginated, searchable, and filterable list of all patients.
   */
  @Get()
  @RequirePermission('patient.list')
  @ResponseMessage(
    MessageCodes.PATIENT_LIST_RETRIEVED,
    'Patients retrieved successfully',
  )
  @ApiOperation({
    summary: 'List and filter patients',
    description:
      'Returns a paginated list of patients. ' +
      'Supports full-text search and optional filters for gender, status, and blood type. ' +
      'Each row includes flattened fields ready for the Patient Management table: ' +
      'avatar, dateOfBirth, gender, phone, bloodType, lastVisit, nextAppointment, assignedDoctor, isActive.',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Full-text search by name, email, phone, or insurance number',
  })
  @ApiQuery({
    name: 'gender',
    required: false,
    type: String,
    description: 'Comma-separated gender values: MALE, FEMALE, OTHER',
    example: 'MALE,FEMALE',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    type: String,
    description: 'Comma-separated status values: active, inactive',
    example: 'active',
  })
  @ApiQuery({
    name: 'bloodType',
    required: false,
    type: String,
    description: 'Comma-separated blood type values (URL-encode the + sign)',
    example: 'A%2B,O%2B',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiResponse({ status: 200, description: 'Patients retrieved successfully' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  findAll(
    @Query() query: PatientSearchQueryDto,
    @CurrentUser() user: Express.User,
  ) {
    // Filtering by a hidden field would reveal it
    const bloodType = hasPermission(user, 'vitals.read')
      ? query.bloodType
      : undefined;
    return this.patientsService.findAll({ ...query, bloodType });
  }

  /**
   * GET /admin/patients/export
   * Export patients to Excel.
   */
  @Get('export')
  @RequirePermission('patient.export')
  @ApiOperation({
    summary: 'Export patients to Excel',
    description:
      'Generates and downloads an Excel file containing the filtered patient list.',
  })
  async export(
    @Query() query: PatientSearchQueryDto,
    @Res() res: Response,
    @CurrentUser() user: Express.User,
  ) {
    await this.auditService.record(user, {
      action: 'RECORD_EXPORT',
      entityType: 'PatientProfile',
      detail: { ...query },
    });
    const buffer = await this.patientsService.exportToExcel(query);

    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="patients.xlsx"',
      'Content-Length': buffer.byteLength,
    });

    res.end(buffer);
  }

  /**
   * GET /admin/patients/stats
   * KPI statistics for the Patient Management dashboard cards.
   */
  @Get('stats')
  @RequirePermission('patient.list')
  @ResponseMessage(
    MessageCodes.PATIENT_STATS_RETRIEVED,
    'Patient statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get patient KPI statistics',
    description:
      'Returns the four KPI values displayed on the Patient Management page: ' +
      'totalPatients, newThisMonth, patientsToday, activeAppointments — ' +
      'each accompanied by a trend percentage vs the previous period.',
  })
  @ApiResponse({
    status: 200,
    description: 'Patient statistics retrieved successfully',
  })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getStats() {
    return this.patientsService.getStats();
  }

  /**
   * GET /admin/patients/:id
   * Full detail of a single patient including PatientProfile.
   */
  @Get(':id')
  @RequirePermission('patient.list')
  @ResponseMessage(
    MessageCodes.PATIENT_RETRIEVED,
    'Patient details retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get patient by ID',
    description:
      'Returns the full User record together with the PatientProfile (insurance, allergies, chronic conditions, etc.).',
  })
  @ApiParam({ name: 'id', description: 'Patient user UUID' })
  @ApiResponse({ status: 200, description: 'Patient retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Patient not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  async findOne(@Param('id') id: string, @CurrentUser() user: Express.User) {
    const patient = await this.patientsService.findOne(id);
    if (hasPermission(user, 'allergy.read')) await this.logAccess(user, id);
    return patient;
  }

  /**
   * PATCH /admin/patients/:id
   * Update patient user fields and PatientProfile in one request.
   */
  @Patch(':id')
  @RequirePermission('patient.edit')
  @ResponseMessage(MessageCodes.PATIENT_UPDATED, 'Patient updated successfully')
  @ApiOperation({
    summary: 'Update patient profile',
    description:
      'Updates User fields (name, phone, gender, dateOfBirth, address) and ' +
      'PatientProfile fields (insurance details, allergies, chronicConditions, familyHistory) ' +
      'atomically in a single transaction. All fields are optional — only provided fields are updated.',
  })
  @ApiParam({ name: 'id', description: 'Patient user UUID' })
  @ApiResponse({ status: 200, description: 'Patient updated successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation error — invalid request body',
  })
  @ApiResponse({ status: 404, description: 'Patient not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  async update(
    @Param('id') id: string,
    @Body() dto: AdminUpdatePatientDto,
    @CurrentUser() user: Express.User,
  ) {
    const patient = await this.patientsService.update(
      id,
      withoutHealthFields(user, dto),
    );
    await this.logAccess(user, id, 'RECORD_EDIT');
    return patient;
  }

  /**
   * GET /admin/patients/:id/health-profile
   * Medical summary: allergies, chronic conditions, family history, vitals.
   */
  @Get(':id/health-profile')
  @RequirePermission('emr.read.all')
  @ResponseMessage(
    MessageCodes.PATIENT_HEALTH_PROFILE_RETRIEVED,
    'Patient health profile retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get patient health profile',
    description:
      'Returns the medical summary section of the PatientProfile: ' +
      'allergies, chronicConditions, familyHistory, bloodType, heightCm, weightKg.',
  })
  @ApiParam({ name: 'id', description: 'Patient user UUID' })
  @ApiResponse({
    status: 200,
    description: 'Patient health profile retrieved successfully',
  })
  @ApiResponse({ status: 404, description: 'Patient not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  async getHealthProfile(
    @Param('id') id: string,
    @CurrentUser() user: Express.User,
  ) {
    const profile = await this.patientsService.getHealthProfile(id);
    await this.logAccess(user, id);
    return profile;
  }

  private logAccess(
    user: Express.User,
    id: string,
    action: 'RECORD_VIEW' | 'RECORD_EDIT' = 'RECORD_VIEW',
  ) {
    return this.auditService.record(user, {
      action,
      entityType: 'PatientProfile',
      entityId: id,
      patientProfileId: id,
    });
  }
}
