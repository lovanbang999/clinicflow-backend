import { Body, Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { MedicalRecordsService } from './medical-records.service';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('Medical Records')
@ApiBearerAuth('access-token')
@Controller('medical-records')
export class MedicalRecordsController {
  constructor(private readonly medicalRecordsService: MedicalRecordsService) {}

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
}
