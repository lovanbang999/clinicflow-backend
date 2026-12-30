import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { DiseaseReportedDto, NewIncidentDto } from './safety.dto';
import { SafetyService } from './safety.service';

@ApiTags('Safety')
@ApiBearerAuth('access-token')
@Controller('safety')
export class SafetyController {
  constructor(private readonly service: SafetyService) {}

  @Get('alerts')
  @RequirePermission('account.self')
  @ApiOperation({ summary: 'What cannot wait, for the person who asks' })
  alerts(@CurrentUser() user: Express.User) {
    return this.service.alerts(user);
  }

  @Get('incidents')
  @RequirePermission('incident.report')
  @ApiOperation({ summary: 'Own reports, or all of them for the lead' })
  incidents(@CurrentUser() user: Express.User) {
    return this.service.incidents(user);
  }

  @Post('incidents')
  @RequirePermission('incident.report')
  @ApiOperation({ summary: 'Something went wrong, or nearly' })
  report(@Body() dto: NewIncidentDto, @CurrentUser() user: Express.User) {
    return this.service.report(dto, user);
  }

  @Get('diseases')
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'Notifiable diseases that nobody reported yet' })
  diseases(@CurrentUser() user: Express.User) {
    return this.service.diseases(user);
  }

  @Post('diseases/:id/reported')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('disease.report')
  @ApiOperation({ summary: 'The health station knows' })
  diseaseReported(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DiseaseReportedDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.diseaseReported(id, dto.how, user);
  }
}
