import { coded } from 'src/common/exceptions/coded';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { StaffRole } from '@prisma/client';
import { StaffService } from 'src/modules/users/services/staff.service';
import { CreateStaffDto } from 'src/modules/users/dto/create-staff.dto';
import { FilterUserDto } from 'src/modules/users/dto/filter-user.dto';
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
   * GET /admin/users
   * List all users with filtering + pagination
   */
  @Get('users')
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'Users retrieved successfully',
  )
  @ApiOperation({
    summary: 'List all users',
    description:
      'Returns a paginated, filterable list of the staff. ' +
      'Supports filtering by role, active status, and full-text search on name/email.',
  })
  @ApiQuery({
    name: 'role',
    required: false,
    enum: StaffRole,
    description: 'Filter by role',
  })
  @ApiQuery({
    name: 'isActive',
    required: false,
    type: Boolean,
    description: 'Filter by account status',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Search by name or email',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiResponse({ status: 200, description: 'Users retrieved successfully' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getUsers(@Query() filterDto: FilterUserDto) {
    return this.staffService.findAll(filterDto);
  }

  /**
   * GET /admin/users/statistics
   * Aggregate statistics for User Management stat cards
   */
  @Get('users/statistics')
  @ResponseMessage(
    MessageCodes.USER_STATISTICS_RETRIEVED,
    'User statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'User statistics',
    description:
      'Returns aggregate statistics: totalUsers, activeUsers, inactiveUsers, ' +
      'usersByRole breakdown, and doctorProfileCount. Used to populate the 4 stat cards.',
  })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved successfully',
  })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getUserStatistics() {
    return this.staffService.getStatistics();
  }

  /**
   * GET /admin/users/:id
   * Get single user detail
   */
  @Get('users/:id')
  @ResponseMessage(
    MessageCodes.USER_RETRIEVED,
    'User details retrieved successfully',
  )
  @ApiOperation({ summary: 'Get user by ID' })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiResponse({ status: 200, description: 'User retrieved successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  getUserById(@Param('id') id: string) {
    return this.staffService.findOne(id);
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
      throw new ForbiddenException(
        coded('USER.OWN_ACCOUNT', 'Cannot lock your own account'),
      );
    }
    return this.staffService.setActive(actor, id, dto.isActive, dto.reason);
  }

  /**
   * DELETE /admin/users/:id
   * Soft-delete a user (stamps deletedAt, sets isActive = false)
   */
  @Delete('users/:id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.USER_DELETED, 'User soft-deleted successfully')
  @ApiOperation({
    summary: 'Soft-delete a user',
    description:
      'Soft-deletes the user by stamping deletedAt with the current timestamp and setting isActive to false. ' +
      'The record is fully retained in the database for audit purposes and will no longer appear in any user listing. ' +
      'This action cannot be undone from the API — contact a database admin to restore.',
  })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiResponse({ status: 200, description: 'User soft-deleted successfully' })
  @ApiResponse({
    status: 404,
    description: 'User not found or already deleted',
  })
  @ApiResponse({ status: 403, description: 'Forbidden, permission missing' })
  deleteUser(@CurrentUser('id') actorId: string, @Param('id') id: string) {
    if (actorId === id) {
      throw new ForbiddenException(
        coded('USER.OWN_ACCOUNT', 'Cannot delete your own account'),
      );
    }
    return this.staffService.remove(id);
  }
}
