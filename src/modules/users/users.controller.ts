import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { withoutHealthFields } from 'src/common/permissions/health-fields';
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
import { PatientsService } from 'src/modules/users/services/patients.service';
import { TechniciansService } from 'src/modules/users/services/technicians.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { FilterPatientDto } from './dto/filter-patient.dto';
import {
  CreateGuestPatientDto,
  RegisterPatientDto,
} from './dto/quick-create-patient.dto';
import { UpdatePatientProfileDto } from './dto/update-patient-profile.dto';
import { UpdateLocaleDto } from './dto/update-locale.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
@ApiBearerAuth('JWT-auth')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly techniciansService: TechniciansService,
    private readonly patientsService: PatientsService,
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

  @Get('public/doctors/:id')
  @Public()
  @ResponseMessage(MessageCodes.USER_RETRIEVED, 'Doctor retrieved successfully')
  @ApiOperation({
    summary: 'Get doctor by ID (Public - No auth required)',
    description:
      'Retrieve detailed information of a specific doctor based on their ID without authentication',
  })
  @ApiResponse({
    status: 200,
    description: 'Doctor retrieved successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'Doctor not found',
  })
  getPublicDoctor(@Param('id') id: string) {
    return this.usersService.findPublicDoctor(id);
  }

  // AUTHENTICATED ENDPOINTS

  @Post('receptionist/patients/account')
  @RequirePermission('patient.edit')
  @ResponseMessage(
    MessageCodes.USER_CREATED,
    'Patient account created successfully',
  )
  @ApiOperation({
    summary: 'Create a patient with a system account',
    description:
      'Creates a full user account and a linked patient profile. If the patient exists as a guest, upgrades them. If they already have an account, returns existing profile.',
  })
  @ApiResponse({
    status: 201,
    description: 'Patient account created successfully',
  })
  registerPatient(
    @CurrentUser() user: Express.User,
    @Body() dto: RegisterPatientDto,
  ) {
    return this.patientsService.registerPatient(withoutHealthFields(user, dto));
  }

  @Post('receptionist/patients/guest')
  @RequirePermission('patient.edit')
  @ResponseMessage(
    MessageCodes.USER_CREATED,
    'Guest patient created successfully',
  )
  @ApiOperation({
    summary: 'Create a guest patient medical record',
    description:
      'Creates only a patient profile (guest) without a system account. If the patient already exists, returns the existing profile.',
  })
  @ApiResponse({
    status: 201,
    description: 'Guest patient record created successfully',
  })
  createGuestPatient(
    @CurrentUser() user: Express.User,
    @Body() dto: CreateGuestPatientDto,
  ) {
    return this.patientsService.createGuestPatient(
      withoutHealthFields(user, dto),
    );
  }

  @Get('receptionist/patients')
  @RequirePermission('patient.list')
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'Patient profiles retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get all patient profiles including guests',
    description:
      'Retrieve paginated list of patient profiles (both guests and registered users) with search by name, phone, or code',
  })
  @ApiResponse({
    status: 200,
    description: 'Patient profiles retrieved successfully',
  })
  findAllPatients(@Query() filterDto: FilterPatientDto) {
    return this.patientsService.findAllPatients(filterDto);
  }

  @Get('receptionist/patients/stats')
  @RequirePermission('patient.list')
  @ResponseMessage(
    MessageCodes.PATIENT_STATS_RETRIEVED,
    'Patient statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get patient statistics',
    description:
      'Returns summary counts: total, new today, and active appointments.',
  })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved successfully',
  })
  getPatientsStats() {
    return this.patientsService.getPatientsStats();
  }

  @Patch('receptionist/patients/:id')
  @RequirePermission('patient.edit')
  @ResponseMessage(
    MessageCodes.PATIENT_UPDATED,
    'Patient profile updated successfully',
  )
  @ApiOperation({
    summary: 'Update patient profile',
    description: 'Atomically updates User and PatientProfile record.',
  })
  @ApiResponse({
    status: 200,
    description: 'Patient updated successfully',
  })
  updatePatientProfile(
    @CurrentUser() user: Express.User,
    @Param('id') id: string,
    @Body() dto: UpdatePatientProfileDto,
  ) {
    return this.patientsService.updatePatientProfile(
      id,
      withoutHealthFields(user, dto),
    );
  }

  @Get('technicians')
  @RequirePermission('order.create', 'order.read', 'staff.manage')
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'Technicians retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get all active technicians with specializations',
    description:
      'Doctor uses this to select a technician when ordering a lab test. Filter by categoryId to get matching technicians.',
  })
  @ApiQuery({
    name: 'categoryId',
    required: false,
    description:
      'Filter by service category (returns technicians with that specialization)',
  })
  getTechnicians(@Query('categoryId') categoryId?: string) {
    return this.techniciansService.getTechnicians(categoryId);
  }

  @Post('technicians/:id/specializations')
  @RequirePermission('staff.manage')
  @ResponseMessage(
    MessageCodes.USER_UPDATED,
    'Specialization added successfully',
  )
  @ApiOperation({
    summary: 'Add specialization category to technician',
  })
  addTechnicianSpecialization(
    @Param('id') technicianId: string,
    @Body('categoryId') categoryId: string,
  ) {
    return this.techniciansService.addTechnicianSpecialization(
      technicianId,
      categoryId,
    );
  }

  @Delete('technicians/:id/specializations/:categoryId')
  @RequirePermission('staff.manage')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.USER_UPDATED,
    'Specialization removed successfully',
  )
  @ApiOperation({
    summary: 'Remove specialization category from technician',
  })
  removeTechnicianSpecialization(
    @Param('id') technicianId: string,
    @Param('categoryId') categoryId: string,
  ) {
    return this.techniciansService.removeTechnicianSpecialization(
      technicianId,
      categoryId,
    );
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
