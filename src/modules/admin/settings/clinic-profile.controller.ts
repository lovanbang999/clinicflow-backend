import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Authenticated } from 'src/common/decorators/authenticated.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { JwtAuthGuard } from 'src/core/guards/jwt-auth.guard';
import { RolesGuard } from 'src/core/guards/roles.guard';
import { AdminSettingsService } from './admin-settings.service';

@ApiTags('clinic profile')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('clinic-profile')
export class ClinicProfileController {
  constructor(private readonly settingsService: AdminSettingsService) {}

  @Get()
  @Authenticated()
  @ResponseMessage(
    MessageCodes.SETTINGS_RETRIEVED,
    'Clinic profile retrieved successfully',
  )
  @ApiOperation({ summary: 'Clinic details printed on documents' })
  getClinicProfile() {
    return this.settingsService.getPrintedClinicProfile();
  }
}
