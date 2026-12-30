import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { DiseasesService } from './diseases.service';
import { IncidentsService } from './incidents.service';
import {
  CaseCodeDto,
  DiseaseListDto,
  DiseaseReasonDto,
  DiseaseReportedDto,
  IncidentCallDto,
  IncidentReviewDto,
  NewIncidentDto,
} from './safety.dto';
import { SafetyService } from './safety.service';

@ApiTags('Safety')
@ApiBearerAuth('access-token')
@Controller('safety')
export class SafetyController {
  constructor(
    private readonly service: SafetyService,
    private readonly incidents: IncidentsService,
    private readonly diseases: DiseasesService,
  ) {}

  @Get('alerts')
  @RequirePermission('account.self')
  @ApiOperation({ summary: 'What cannot wait, for the person who asks' })
  alerts(@CurrentUser() user: Express.User) {
    return this.service.alerts(user);
  }

  // ── Incidents ──────────────────────────────────────────────────────────

  @Get('incidents')
  @RequirePermission('incident.report')
  @ApiOperation({ summary: 'Own reports, or all of them for the lead' })
  incidentList(@CurrentUser() user: Express.User) {
    return this.incidents.list(user);
  }

  @Post('incidents')
  @RequirePermission('incident.report')
  @ApiOperation({ summary: 'Something went wrong, or nearly' })
  report(@Body() dto: NewIncidentDto, @CurrentUser() user: Express.User) {
    return this.incidents.report(dto, user);
  }

  @Get('incidents/staff')
  @RequirePermission('emergency.review')
  @ApiOperation({ summary: 'Who can be made responsible' })
  staff() {
    return this.incidents.staff();
  }

  @Post('incidents/:id/seen')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('emergency.review')
  seen(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.incidents.seen(id, user);
  }

  @Post('incidents/:id/called')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('emergency.review')
  @ApiOperation({ summary: 'The health department knows by phone' })
  called(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IncidentCallDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.incidents.called(id, dto, user);
  }

  @Patch('incidents/:id')
  @RequirePermission('emergency.review')
  @ApiOperation({ summary: 'Cause and prevention, and closing it' })
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IncidentReviewDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.incidents.review(id, dto, user);
  }

  // ── Notifiable diseases ────────────────────────────────────────────────

  @Get('diseases')
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'Every case and how far its report is' })
  diseaseList(@CurrentUser() user: Express.User) {
    return this.diseases.list(user);
  }

  @Put('diseases/list')
  @RequirePermission('emergency.review')
  @ApiOperation({ summary: 'The clinical lead signs what has to be reported' })
  signList(
    @Body() { codes }: DiseaseListDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.diseases.signList(codes, user);
  }

  @Post('diseases/:id/reported')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'The health station knows' })
  reported(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DiseaseReportedDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.diseases.reported(id, dto, user);
  }

  @Post('diseases/:id/case-code')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'The case is in the national system' })
  caseCode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { code }: CaseCodeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.diseases.caseCode(id, code, user);
  }

  @Post('diseases/:id/correction')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'It was something else, and the station knows' })
  correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: DiseaseReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.diseases.correct(id, reason, user);
  }

  @Post('diseases/:id/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'It was something else, and nobody was told' })
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: DiseaseReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.diseases.withdraw(id, reason, user);
  }
}
