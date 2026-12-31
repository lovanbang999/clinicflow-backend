import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { NewScreenDto, OpenScreenDto } from './displays.dto';
import { DisplaysService } from './displays.service';

@ApiTags('Waiting room screens')
@ApiBearerAuth('access-token')
@Controller('displays')
export class DisplaysController {
  constructor(private readonly service: DisplaysService) {}

  @Get()
  @RequirePermission('queue.manage', 'settings.edit')
  @ApiOperation({ summary: 'Which screens there are, and when they were on' })
  list() {
    return this.service.list();
  }

  @Post()
  @RequirePermission('queue.manage', 'settings.edit')
  @ApiOperation({ summary: 'A new screen and its code' })
  add(@Body() { name }: NewScreenDto, @CurrentUser() user: Express.User) {
    return this.service.add(name, user);
  }

  @Post(':id/code')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('queue.manage', 'settings.edit')
  @ApiOperation({ summary: 'Another code. The screen goes dark until then' })
  newCode(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.newCode(id, user);
  }

  @Delete(':id')
  @RequirePermission('queue.manage', 'settings.edit')
  @ApiOperation({ summary: 'The screen is gone' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.remove(id, user);
  }

  @Public()
  @Throttle({ short: { ttl: 60_000, limit: 5 } })
  @Post('open')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'The television types its code' })
  open(@Body() { code }: OpenScreenDto) {
    return this.service.open(code);
  }

  @Public()
  @Get('board')
  @ApiOperation({ summary: 'Numbers and shortened names, by room' })
  board(@Headers('x-display-key') key?: string) {
    return this.service.board(key);
  }
}
