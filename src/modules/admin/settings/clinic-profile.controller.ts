import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { AdminSettingsService } from './admin-settings.service';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('clinic profile')
@ApiBearerAuth('JWT-auth')
@RequirePermission('account.self')
@Controller('clinic-profile')
export class ClinicProfileController {
  constructor(private readonly settingsService: AdminSettingsService) {}

  @Get()
  @ResponseMessage(
    MessageCodes.SETTINGS_RETRIEVED,
    'Clinic profile retrieved successfully',
  )
  @ApiOperation({ summary: 'Clinic details printed on documents' })
  getClinicProfile() {
    return this.settingsService.getPrintedClinicProfile();
  }
}
