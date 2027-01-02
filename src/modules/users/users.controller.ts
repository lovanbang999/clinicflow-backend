import { Body, Controller, Get, Patch, Query, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import {
  AllowTemporaryPassword,
  RequirePermission,
} from 'src/common/permissions/require-permission.decorator';
import { withRefreshCookie } from 'src/config/refresh-cookie.config';
import { TokenService } from 'src/modules/auth/services/token.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateLocaleDto } from './dto/update-locale.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
@ApiBearerAuth('JWT-auth')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly tokenService: TokenService,
  ) {}

  // PUBLIC ENDPOINTS

  @Get('public/doctors')
  @Public()
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'Doctors retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get all doctors (Public - No auth required)',
    description: 'Retrieve list of active doctors for public viewing',
  })
  @ApiQuery({
    name: 'serviceId',
    required: false,
    description:
      'Filter by service ID to find doctors who provide that service',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 100 })
  @ApiResponse({
    status: 200,
    description: 'Doctors retrieved successfully',
  })
  getPublicDoctors(
    @Query('serviceId') serviceId?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.usersService.findPublicDoctors({
      serviceId,
      page: page || 1,
      limit: limit || 100,
    });
  }

  @Get('me')
  @RequirePermission('account.self')
  @ResponseMessage(
    MessageCodes.USER_RETRIEVED,
    'User profile retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get current user profile',
    description: 'Get the profile of the currently authenticated user',
  })
  @ApiResponse({
    status: 200,
    description: 'User profile retrieved successfully',
  })
  getCurrentUser(@CurrentUser('id') userId: string) {
    return this.usersService.findOne(userId);
  }

  @Patch('me')
  @RequirePermission('account.self')
  @ResponseMessage(MessageCodes.USER_UPDATED, 'Profile updated successfully')
  @ApiOperation({
    summary: 'Update current user profile',
    description:
      'Users can update their own profile, not their sign-in or roles',
  })
  @ApiResponse({
    status: 200,
    description: 'Profile updated successfully',
  })
  updateCurrentUser(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(userId, dto);
  }

  @Patch('me/locale')
  @RequirePermission('account.self')
  @AllowTemporaryPassword()
  @ResponseMessage(MessageCodes.USER_UPDATED, 'Language saved')
  @ApiOperation({
    summary: 'Choose the language of my emails and notifications',
  })
  updateLocale(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateLocaleDto,
  ) {
    return this.usersService.updateLocale(userId, dto.locale);
  }

  @Patch('me/password')
  @RequirePermission('account.self')
  @AllowTemporaryPassword()
  @ResponseMessage(MessageCodes.USER_UPDATED, 'Password changed successfully')
  @ApiOperation({
    summary: 'Change password',
    description: 'User can change their own password',
  })
  @ApiResponse({
    status: 200,
    description: 'Password changed successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Current password is incorrect',
  })
  async changePassword(
    @CurrentUser() user: Express.User,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.usersService.changePassword(user.id, dto);
    // Every session ended, so this one gets a new start
    return withRefreshCookie(
      res,
      await this.tokenService.generateTokenPair(user),
    );
  }
}
