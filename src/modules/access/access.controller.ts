import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { buildPagination, getSkip } from 'src/common/utils/pagination.util';
import {
  I_ACCESS_REPOSITORY,
  IAccessRepository,
} from 'src/core/database/interfaces/access.repository.interface';
import { AuditService } from './audit.service';
import {
  AuditLogQueryDto,
  DeniedPageDto,
  EmergencyAccessQueryDto,
  FindPatientQueryDto,
} from './dto/access-queries.dto';
import { OpenEmergencyAccessDto } from './dto/open-emergency-access.dto';
import { ReviewEmergencyAccessDto } from './dto/review-emergency-access.dto';
import { EmergencyAccessService } from './emergency-access.service';

@ApiTags('access')
@ApiBearerAuth('JWT-auth')
@Controller('access')
export class AccessController {
  constructor(
    private readonly emergencyAccessService: EmergencyAccessService,
    private readonly auditService: AuditService,
    @Inject(I_ACCESS_REPOSITORY)
    private readonly accessRepository: IAccessRepository,
  ) {}

  @Get('logs')
  @RequirePermission('audit.read')
  @ResponseMessage(MessageCodes.AUDIT_LOG_RETRIEVED, 'Access log retrieved')
  @ApiOperation({ summary: 'Who read, changed or exported which record' })
  async findLogs(@Query() query: AuditLogQueryDto) {
    const { page = 1, limit = 10, from, to, ...filter } = query;
    const [items, total] = await this.accessRepository.findAuditLogs({
      ...filter,
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      skip: getSkip(page, limit),
      take: limit,
    });
    return { items, pagination: buildPagination(total, page, limit) };
  }

  @Post('denied-pages')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('account.self')
  @ResponseMessage(MessageCodes.PAGE_DENIED_LOGGED, 'Logged')
  @ApiOperation({ summary: 'The interface refused to show a page' })
  async logDeniedPage(
    @CurrentUser() user: Express.User,
    @Body() { path }: DeniedPageDto,
  ) {
    await this.auditService.record(user, {
      action: 'PAGE_DENIED',
      entityType: 'Page',
      entityId: path,
    });
    return null;
  }

  @Get('emergency/patient')
  @RequirePermission('emergency.open')
  @ResponseMessage(MessageCodes.PATIENT_RETRIEVED, 'Patient found')
  @ApiOperation({ summary: 'Find one patient by full code or phone number' })
  findPatient(
    @CurrentUser() user: Express.User,
    @Query() { q }: FindPatientQueryDto,
  ) {
    return this.emergencyAccessService.findPatient(user, q.trim());
  }

  @Get('emergency/active')
  @RequirePermission('emergency.open')
  @ResponseMessage(MessageCodes.EMERGENCY_LIST_RETRIEVED, 'Open accesses')
  @ApiOperation({ summary: 'My emergency accesses that have not expired' })
  findActive(@CurrentUser() user: Express.User) {
    return this.emergencyAccessService.findActive(user);
  }

  @Post('emergency')
  @RequirePermission('emergency.open')
  @ResponseMessage(MessageCodes.EMERGENCY_OPENED, 'Record opened')
  @ApiOperation({ summary: 'Open the record of a patient who is not mine' })
  open(@CurrentUser() user: Express.User, @Body() dto: OpenEmergencyAccessDto) {
    return this.emergencyAccessService.open(user, dto);
  }

  @Get('emergency')
  @RequirePermission('emergency.review')
  @ResponseMessage(MessageCodes.EMERGENCY_LIST_RETRIEVED, 'Accesses retrieved')
  @ApiOperation({ summary: 'Emergency accesses to review' })
  findAll(@Query() query: EmergencyAccessQueryDto) {
    return this.emergencyAccessService.findAll(query);
  }

  @Patch('emergency/:id/review')
  @RequirePermission('emergency.review')
  @ResponseMessage(MessageCodes.EMERGENCY_REVIEWED, 'Review saved')
  @ApiOperation({ summary: 'Confirm that an emergency access was looked at' })
  review(
    @CurrentUser() user: Express.User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { note }: ReviewEmergencyAccessDto,
  ) {
    return this.emergencyAccessService.review(user, id, note);
  }
}
