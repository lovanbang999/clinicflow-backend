import { Controller, Get, Patch, Body } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AdminSettingsService } from './admin-settings.service';
import { UpdateClinicProfileDto } from './dto/clinic-profile.dto';
import { UpdateFlowSettingsDto } from './dto/flow-settings.dto';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('admin - settings')
@ApiBearerAuth('JWT-auth')
@RequirePermission('settings.edit')
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settingsService: AdminSettingsService) {}

  @Get()
  @ResponseMessage(
    MessageCodes.SETTINGS_RETRIEVED,
    'All system settings retrieved successfully',
  )
  @ApiOperation({ summary: 'Get all system settings' })
  getAllSettings() {
    return this.settingsService.getAllSettings();
  }

  @Patch('clinic-profile')
  @ResponseMessage(
    MessageCodes.SETTINGS_UPDATED,
    'Clinic profile settings updated successfully',
  )
  @ApiOperation({ summary: 'Update clinic profile settings' })
  updateClinicProfile(
    @Body() dto: UpdateClinicProfileDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.settingsService.updateSettings(
      'CLINIC',
      dto as unknown as Record<string, unknown>,
      user,
    );
  }

  @Patch('flow')
  @ResponseMessage(
    MessageCodes.SETTINGS_UPDATED,
    'Visit flow settings updated successfully',
  )
  @ApiOperation({ summary: 'Switches for how visits run in this clinic' })
  updateFlow(
    @Body() dto: UpdateFlowSettingsDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.settingsService.updateFlowSettings(dto, user);
  }
}
