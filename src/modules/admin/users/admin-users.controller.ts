import { ApiException } from 'src/common/exceptions/api.exception';
import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
  ApiResponse,
} from '@nestjs/swagger';
import { StaffService } from 'src/modules/users/services/staff.service';
import { CreateStaffDto } from 'src/modules/users/dto/create-staff.dto';
import { AdminSuspendUserDto } from './dto/admin-suspend-user.dto';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { TeamService } from 'src/modules/users/services/team.service';
import { UpdateStaffDto } from 'src/modules/users/dto/update-staff.dto';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('admin - users')
@ApiBearerAuth('JWT-auth')
@RequirePermission('staff.manage')
@Controller('admin')
export class AdminUsersController {
  constructor(
    private readonly staffService: StaffService,
    private readonly team: TeamService,
  ) {}

  @Get('team')
  @ApiOperation({
    summary: 'Everybody who works here and how their account is',
  })
  getTeam() {
    return this.team.list();
  }

  @Post('users/:id/unlock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Lets somebody try again after wrong passwords' })
  async unlock(
    @CurrentUser() actor: Express.User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.staffService.unlock(actor, id);
  }

  /**
   * POST /admin/users
   * Create a new user account
   */
  @Post('users')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage(MessageCodes.USER_CREATED, 'User created successfully')
  @ApiOperation({
    summary: 'Create a new user',
    description:
      'Creates a staff account with one or more roles and returns its temporary password. ' +
      'Use isActive=false to create the account in a disabled state.',
  })
  @ApiResponse({ status: 201, description: 'User created successfully' })
  @ApiResponse({ status: 409, description: 'Email or phone already exists' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  createUser(@CurrentUser() actor: Express.User, @Body() dto: CreateStaffDto) {
    return this.staffService.create(actor, dto);
  }

  /**
   * PATCH /admin/users/:id
   * Update user information (name, email, role, etc.)
   */
  @Patch('users/:id')
  @ResponseMessage(MessageCodes.USER_UPDATED, 'User updated successfully')
  @ApiOperation({
    summary: 'Update user',
    description: 'Changes details and roles of a staff member.',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiResponse({ status: 200, description: 'User updated successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 409, description: 'Email or phone already exists' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  updateUser(
    @CurrentUser() actor: Express.User,
    @Param('id') id: string,
    @Body() dto: UpdateStaffDto,
  ) {
    return this.staffService.update(actor, id, dto);
  }

  @Post('users/:id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.USER_PASSWORD_RESET, 'New password issued')
  @ApiOperation({
    summary: 'Issue a new temporary password, shown only in this answer',
  })
  resetPassword(
    @CurrentUser() actor: Express.User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.staffService.resetPassword(actor, id);
  }

  /**
   * PATCH /admin/users/:id/suspend
   * Suspend or reinstate a user account
   */
  @Patch('users/:id/suspend')
  @ResponseMessage(
    MessageCodes.USER_UPDATED,
    'User status updated successfully',
  )
  @ApiOperation({
    summary: 'Suspend or reinstate a user',
    description:
      'Toggles the isActive flag. Pass { isActive: false } to suspend, ' +
      '{ isActive: true } to reinstate. This is a soft operation — no data is deleted.',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiResponse({ status: 200, description: 'User status updated successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  suspendUser(
    @Param('id') id: string,
    @Body() dto: AdminSuspendUserDto,
    @CurrentUser() actor: Express.User,
  ) {
    if (actor.id === id) {
      throw new ApiException('USER.OWN_ACCOUNT');
    }
    return this.staffService.setActive(actor, id, dto.isActive, dto.reason);
  }
}
