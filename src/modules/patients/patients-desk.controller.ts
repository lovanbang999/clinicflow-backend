import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  MergePatientsDto,
  NewPatientDto,
  PairDto,
  PatientDetailsDto,
  PatientSearchDto,
} from './dto/patient.dto';
import { PatientsDeskService } from './patients-desk.service';

@ApiTags('Patients')
@ApiBearerAuth('access-token')
@Controller('patients')
export class PatientsDeskController {
  constructor(private readonly patients: PatientsDeskService) {}

  @Get()
  @RequirePermission('patient.list')
  @ApiOperation({ summary: 'By name, code, phone or national ID' })
  search(@Query() { search }: PatientSearchDto) {
    return this.patients.search(search);
  }

  @Post()
  @RequirePermission('patient.edit')
  @ApiOperation({ summary: 'A new patient. Refused when already registered' })
  create(@Body() dto: NewPatientDto, @CurrentUser() user: Express.User) {
    return this.patients.create(dto, user);
  }

  @Get('duplicates')
  @RequirePermission('patient.merge')
  @ApiOperation({ summary: 'Pairs that look like one person' })
  duplicates() {
    return this.patients.duplicates();
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('patient.merge')
  @ApiOperation({ summary: 'Join two profiles of one person' })
  merge(@Body() dto: MergePatientsDto, @CurrentUser() user: Express.User) {
    return this.patients.merge(dto, user);
  }

  @Post('merges/:mergeId/undo')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('patient.merge')
  @ApiOperation({ summary: 'They were two people after all' })
  undoMerge(
    @Param('mergeId', ParseUUIDPipe) mergeId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.patients.undoMerge(mergeId, user);
  }

  @Post('not-duplicates')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('patient.merge')
  @ApiOperation({ summary: 'Two people who look alike on paper' })
  notDuplicate(@Body() dto: PairDto, @CurrentUser() user: Express.User) {
    return this.patients.notDuplicate(dto, user);
  }

  @Get(':id')
  @RequirePermission('patient.list')
  @ApiOperation({ summary: 'Personal details, relatives, visits' })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.patients.detail(id);
  }

  @Put(':id')
  @RequirePermission('patient.edit')
  @ApiOperation({ summary: 'Personal details and relatives' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PatientDetailsDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.patients.update(id, dto, user);
  }
}
