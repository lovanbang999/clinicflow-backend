import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { ReasonDto } from 'src/modules/visits/dto/visit.dto';
import {
  ConfirmRequestDto,
  NewRequestDto,
  RequestQueryDto,
  ReviewRequestDto,
} from './dto/appointment.dto';
import { RequestsService } from './requests.service';

@ApiTags('Online requests')
@ApiBearerAuth('access-token')
@Controller('service-requests')
export class RequestsController {
  constructor(private readonly service: RequestsService) {}

  @Post()
  @RequirePermission('care.self')
  @ApiOperation({ summary: 'Ask for services before coming' })
  create(@Body() dto: NewRequestDto, @CurrentUser() user: Express.User) {
    return this.service.create(dto, user);
  }

  @Get('mine')
  @RequirePermission('care.self')
  @ApiOperation({ summary: 'What the patient asked for' })
  mine(@CurrentUser() user: Express.User) {
    return this.service.mine(user);
  }

  @Get()
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'For the front desk: without allergies' })
  list(@Query() query: RequestQueryDto) {
    return this.service.list(query.status);
  }

  @Get('to-review')
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'What waits for the doctor who asks' })
  toReview(@CurrentUser() user: Express.User) {
    return this.service.ofDoctor(user.id);
  }

  @Get('visit/:visitId')
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'What this patient asked for' })
  ofVisit(
    @Param('visitId', ParseUUIDPipe) visitId: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.ofVisit(visitId, user);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'Holds the time' })
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmRequestDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.confirm(id, dto.callNote, user);
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'With a reason the patient reads' })
  decline(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.decline(id, dto.reason, user);
  }

  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('visit.examine')
  @ApiOperation({ summary: 'One decision for each service' })
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewRequestDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.review(id, dto.items, user);
  }

  @Post(':id/order')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('order.create')
  @ApiOperation({ summary: 'Approved services become orders' })
  order(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.order(id, user);
  }
}
