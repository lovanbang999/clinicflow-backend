import { Controller, Get, Patch, Body } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AdminSettingsService } from './admin-settings.service';
import { UpdateClinicProfileDto } from './dto/clinic-profile.dto';
import { UpdateBookingRulesDto } from './dto/booking-rules.dto';
import { UpdateFlowSettingsDto } from './dto/flow-settings.dto';
import { UpdateNotificationConfigDto } from './dto/notification-config.dto';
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
    @CurrentUser('id') userId: string,
  ) {
    return this.settingsService.updateSettings(
      'CLINIC',
      dto as unknown as Record<string, unknown>,
      userId,
    );
  }

  @Patch('booking-rules')
  @ResponseMessage(
    MessageCodes.SETTINGS_UPDATED,
    'Booking/scheduling rules updated successfully',
  )
  @ApiOperation({ summary: 'Update booking/scheduling rules' })
  updateBookingRules(
    @Body() dto: UpdateBookingRulesDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.settingsService.updateSettings(
      'BOOKING',
      dto as unknown as Record<string, unknown>,
      userId,
    );
  }

  @Patch('notifications')
  @ResponseMessage(
    MessageCodes.SETTINGS_UPDATED,
    'Notification settings updated successfully',
  )
  @ApiOperation({
    summary: 'Update notification/communication settings',
  })
  updateNotifications(
    @Body() dto: UpdateNotificationConfigDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.settingsService.updateSettings(
      'NOTIFICATION',
      dto as unknown as Record<string, unknown>,
      userId,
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
    @CurrentUser('id') userId: string,
  ) {
    return this.settingsService.updateFlowSettings(dto, userId);
  }
}
