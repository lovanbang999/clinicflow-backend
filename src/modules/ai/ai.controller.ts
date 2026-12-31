import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { AiSessionService } from './ai-session.service';
import { AssistantService } from './assistant.service';
import { ChatDto } from './dto/ai-chat.dto';

@ApiTags('assistant')
@ApiBearerAuth('JWT-auth')
@RequirePermission('care.self')
@Controller('ai')
export class AiController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly sessions: AiSessionService,
  ) {}

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @Throttle({ medium: { ttl: 60_000, limit: 10 } })
  @ApiOperation({ summary: 'Ask about booking, hours, prices or the way' })
  chat(
    @Body() { message, ...options }: ChatDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.assistant.chat(user.id, message, options);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Own conversations, newest first' })
  list(@CurrentUser() user: Express.User) {
    return this.sessions.list(user.id);
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'One conversation' })
  one(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.sessions.one(id, user.id);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deleted for good' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.sessions.remove(id, user.id);
  }
}
