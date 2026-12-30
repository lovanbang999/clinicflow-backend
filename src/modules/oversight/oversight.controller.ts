import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { ComplianceService } from './compliance.service';
import { DUTIES } from './duties';
import type { Duty } from './duties';
import {
  DataRequestDoneDto,
  DutyDto,
  LimitsDto,
  NewDataRequestDto,
  ReviewedDto,
  SignedQueryDto,
} from './oversight.dto';
import { ReviewService } from './review.service';

const DutyKey = new ParseEnumPipe(
  Object.fromEntries(DUTIES.map((d) => [d, d])),
);

@ApiTags('Review')
@ApiBearerAuth('access-token')
@RequirePermission('emergency.review')
@Controller('review')
export class ReviewController {
  constructor(private readonly review: ReviewService) {}

  @Get('findings')
  @ApiOperation({ summary: 'Records somebody has to look at again' })
  findings() {
    return this.review.findings();
  }

  @Post('findings/reviewed')
  @HttpCode(HttpStatus.OK)
  reviewed(@Body() { key }: ReviewedDto, @CurrentUser() user: Express.User) {
    return this.review.reviewed(key, user);
  }

  @Get('signed')
  @ApiOperation({ summary: 'Signed records, the newest first' })
  signed(@Query() { page }: SignedQueryDto) {
    return this.review.signed(page);
  }

  @Get('limits')
  @ApiOperation({ summary: 'Beyond which value the doctor is called at once' })
  limits() {
    return this.review.limits();
  }

  @Put('limits')
  @ApiOperation({ summary: 'Signs the whole list. It counts from now on' })
  signLimits(@Body() dto: LimitsDto, @CurrentUser() user: Express.User) {
    return this.review.signLimits(dto, user);
  }
}

@ApiTags('Compliance')
@ApiBearerAuth('access-token')
@Controller('compliance')
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get()
  @RequirePermission('compliance.read')
  @ApiOperation({ summary: 'What the clinic still has to prepare' })
  overview(@CurrentUser() user: Express.User) {
    return this.compliance.overview(user);
  }

  @Put('duties/:key')
  @RequirePermission('compliance.read')
  setDuty(
    @Param('key', DutyKey) key: Duty,
    @Body() { isDone }: DutyDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.compliance.setDuty(key, isDone, user);
  }

  @Get('requests')
  @RequirePermission('privacy.manage')
  @ApiOperation({ summary: 'What patients ask about their own data' })
  requests() {
    return this.compliance.requests();
  }

  @Post('requests')
  @RequirePermission('privacy.manage')
  addRequest(
    @Body() dto: NewDataRequestDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.compliance.addRequest(dto, user);
  }

  @Post('requests/:id/done')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('privacy.manage')
  finishRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DataRequestDoneDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.compliance.finishRequest(id, dto, user);
  }
}
