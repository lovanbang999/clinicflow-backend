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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { Authenticated } from 'src/common/decorators/authenticated.decorator';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { JwtAuthGuard } from 'src/core/guards/jwt-auth.guard';
import { RolesGuard } from 'src/core/guards/roles.guard';
import { PatientsService } from 'src/modules/users/services/patients.service';
import { TechniciansService } from 'src/modules/users/services/technicians.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { FilterPatientDto } from './dto/filter-patient.dto';
import { FilterUserDto } from './dto/filter-user.dto';
import {
  CreateGuestPatientDto,
  RegisterPatientDto,
} from './dto/quick-create-patient.dto';
import { UpdatePatientProfileDto } from './dto/update-patient-profile.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly techniciansService: TechniciansService,
    private readonly patientsService: PatientsService,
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

  @Post()
  @Roles(UserRole.ADMIN)
  @ResponseMessage(MessageCodes.USER_CREATED, 'User created successfully')
  @ApiOperation({
    summary: 'Create a new user (ADMIN only)',
    description:
      'Admin can create users with any role. Created users are auto-verified.',
  })
  @ApiResponse({
    status: 201,
    description: 'User created successfully',
  })
  @ApiResponse({
    status: 409,
    description: 'Email or phone already exists',
  })
  create(@Body() createUserDto: CreateUserDto) {
    return this.usersService.create(createUserDto);
  }

  @Post('receptionist/patients/account')
  @Roles(UserRole.RECEPTIONIST, UserRole.ADMIN)
  @ResponseMessage(
    MessageCodes.USER_CREATED,
    'Patient account created successfully',
  )
  @ApiOperation({
    summary: 'Create a patient with a system account (RECEPTIONIST/ADMIN only)',
    description:
      'Creates a full user account and a linked patient profile. If the patient exists as a guest, upgrades them. If they already have an account, returns existing profile.',
  })
  @ApiResponse({
    status: 201,
    description: 'Patient account created successfully',
  })
  registerPatient(@Body() dto: RegisterPatientDto) {
    return this.patientsService.registerPatient(dto);
  }

  @Post('receptionist/patients/guest')
  @Roles(UserRole.RECEPTIONIST, UserRole.ADMIN)
  @ResponseMessage(
    MessageCodes.USER_CREATED,
    'Guest patient created successfully',
  )
  @ApiOperation({
    summary: 'Create a guest patient medical record (RECEPTIONIST/ADMIN only)',
    description:
      'Creates only a patient profile (guest) without a system account. If the patient already exists, returns the existing profile.',
  })
  @ApiResponse({
    status: 201,
    description: 'Guest patient record created successfully',
  })
  createGuestPatient(@Body() dto: CreateGuestPatientDto) {
    return this.patientsService.createGuestPatient(dto);
  }

  @Get('receptionist/patients')
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'Patient profiles retrieved successfully',
  )
  @ApiOperation({
    summary:
      'Get all patient profiles including guests (ADMIN/RECEPTIONIST only)',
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
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  @ResponseMessage(
    MessageCodes.PATIENT_STATS_RETRIEVED,
    'Patient statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get patient statistics (ADMIN/RECEPTIONIST only)',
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
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  @ResponseMessage(
    MessageCodes.PATIENT_UPDATED,
    'Patient profile updated successfully',
  )
  @ApiOperation({
    summary: 'Update patient profile (ADMIN/RECEPTIONIST only)',
    description: 'Atomically updates User and PatientProfile record.',
  })
  @ApiResponse({
    status: 200,
    description: 'Patient updated successfully',
  })
  updatePatientProfile(
    @Param('id') id: string,
    @Body() dto: UpdatePatientProfileDto,
  ) {
    return this.patientsService.updatePatientProfile(id, dto);
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'Users retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get all users with filters (ADMIN/RECEPTIONIST only)',
    description:
      'Retrieve paginated list of users with optional filters for role, status, and search',
  })
  @ApiQuery({ name: 'role', required: false, enum: UserRole })
  @ApiQuery({ name: 'isActive', required: false, type: Boolean })
  @ApiQuery({ name: 'isVerified', required: false, type: Boolean })
  @ApiQuery({
    name: 'search',
    required: false,
    description: 'Search by name, email, or phone',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiResponse({
    status: 200,
    description: 'Users retrieved successfully',
  })
  findAll(@Query() filterDto: FilterUserDto) {
    return this.usersService.findAll(filterDto);
  }

  @Get('technicians')
  @Roles(
    UserRole.ADMIN,
    UserRole.DOCTOR,
    UserRole.RECEPTIONIST,
    UserRole.TECHNICIAN,
  )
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
  @Roles(UserRole.ADMIN)
  @ResponseMessage(
    MessageCodes.USER_UPDATED,
    'Specialization added successfully',
  )
  @ApiOperation({
    summary: 'Add specialization category to technician (ADMIN only)',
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
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    MessageCodes.USER_UPDATED,
    'Specialization removed successfully',
  )
  @ApiOperation({
    summary: 'Remove specialization category from technician (ADMIN only)',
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

  @Get('statistics')
  @Roles(UserRole.ADMIN)
  @ResponseMessage(
    MessageCodes.USER_LIST_RETRIEVED,
    'User statistics retrieved successfully',
  )
  @ApiOperation({
    summary: 'Get user statistics (ADMIN only)',
    description: 'Get aggregated statistics about users',
  })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved successfully',
  })
  getStatistics() {
    return this.usersService.getStatistics();
  }

  @Get('me')
  @Authenticated()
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
  @Authenticated()
  @ResponseMessage(MessageCodes.USER_UPDATED, 'Profile updated successfully')
  @ApiOperation({
    summary: 'Update current user profile',
    description: 'Users can update their own profile (excluding role)',
  })
  @ApiResponse({
    status: 200,
    description: 'Profile updated successfully',
  })
  updateCurrentUser(
    @CurrentUser('id') userId: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    // Prevent users from changing their own role or email
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { role, email, ...safeUpdate } = updateUserDto;
    return this.usersService.update(userId, safeUpdate);
  }

  @Patch('me/password')
  @Authenticated()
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
  changePassword(
    @CurrentUser('id') userId: string,
    @Body() changePasswordDto: ChangePasswordDto,
  ) {
    return this.usersService.changePassword(userId, changePasswordDto);
  }

  @Get(':id')
  @Roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
  @ResponseMessage(MessageCodes.USER_RETRIEVED, 'User retrieved successfully')
  @ApiOperation({
    summary: 'Get user by ID (ADMIN/RECEPTIONIST only)',
  })
  @ApiResponse({
    status: 200,
    description: 'User retrieved successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'User not found',
  })
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ResponseMessage(MessageCodes.USER_UPDATED, 'User updated successfully')
  @ApiOperation({
    summary: 'Update user by ID (ADMIN only)',
    description: 'Admin can update any user including role and status',
  })
  @ApiResponse({
    status: 200,
    description: 'User updated successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'User not found',
  })
  @ApiResponse({
    status: 409,
    description: 'Email or phone already exists',
  })
  update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto) {
    return this.usersService.update(id, updateUserDto);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(MessageCodes.USER_DELETED, 'User deleted successfully')
  @ApiOperation({
    summary: 'Delete user (ADMIN only)',
    description: 'Soft delete user by setting isActive to false',
  })
  @ApiResponse({
    status: 200,
    description: 'User deleted successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'User not found',
  })
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
