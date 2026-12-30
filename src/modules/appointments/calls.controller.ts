import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { CallAttemptDto } from './dto/appointment.dto';
import { CallsService } from './calls.service';

@ApiTags('Calls')
@ApiBearerAuth('access-token')
@Controller('calls')
export class CallsController {
  constructor(private readonly service: CallsService) {}

  @Get()
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'Who to call today' })
  list() {
    return this.service.list();
  }

  @Post(':id/attempts')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('appointment.manage')
  @ApiOperation({ summary: 'What came of a call' })
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CallAttemptDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.record(id, dto, user);
  }
}
