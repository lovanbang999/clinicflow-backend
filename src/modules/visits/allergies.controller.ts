import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { SaveAllergiesDto } from './dto/visit.dto';
import { VisitsService } from './visits.service';

@ApiTags('Allergies')
@ApiBearerAuth('access-token')
@Controller('patients/:patientId/allergies')
export class AllergiesController {
  constructor(private readonly visits: VisitsService) {}

  @Get()
  @RequirePermission('allergy.read')
  @ApiOperation({
    summary: 'Asked or not, and what the patient is allergic to',
  })
  find(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.allergies(patientId, user);
  }

  @Put()
  @RequirePermission('vitals.write', 'patient.health.edit')
  @ApiOperation({ summary: 'The answer to "are you allergic to anything?"' })
  save(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: SaveAllergiesDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.visits.saveAllergies(patientId, dto, user);
  }
}
