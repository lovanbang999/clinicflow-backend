import { coded } from 'src/common/exceptions/coded';
import {
  Controller,
  Post,
  Patch,
  Get,
  Body,
  Param,
  Query,
  Res,
  HttpCode,
  HttpStatus,
  ForbiddenException,
  NotFoundException,
  Inject,
} from '@nestjs/common';
import { Response } from 'express';
import { AiSessionOutcome } from '@prisma/client';
import { AiService } from './ai.service';
import { AiSessionService } from './ai-session.service';
import {
  ChatStreamDto,
  ListSessionsQueryDto,
  ReportSessionDto,
} from './dto/ai-chat.dto';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ResponseMessage } from 'src/common/decorators/response-message.decorator';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@RequirePermission('care.self')
@Controller('ai')
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly aiSessionService: AiSessionService,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
  ) {}

  @Post('chat')
  async chatStream(
    @Body() dto: ChatStreamDto,
    @CurrentUser() user: { id: string },
    @Res() res: Response,
  ) {
    const { history = [], message, sessionId: incomingSessionId } = dto;
    if (incomingSessionId) {
      await this.assertSessionOwnership(incomingSessionId, user.id);
    }

    const sessionId =
      incomingSessionId ?? (await this.aiSessionService.createSession(user.id));
    const profileId = await this.resolvePatientProfileId(user.id);

    this.initSseHeaders(res, sessionId);

    const subscription = this.aiService
      .chatStream(history, message, profileId, user.id, sessionId)
      .subscribe({
        next: (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`),
        error: (e: unknown) => {
          const errMessage = e instanceof Error ? e.message : 'Unknown error';
          res.write(`data: ${JSON.stringify({ error: errMessage })}\n\n`);
          res.end();
        },
        complete: () => res.end(),
      });

    res.on('close', () => subscription.unsubscribe());
  }

  @Patch('session/:id/end')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ResponseMessage(MessageCodes.AI_SESSION_ENDED, 'Session ended successfully')
  async endSession(
    @Param('id') sessionId: string,
    @CurrentUser() user: { id: string },
  ) {
    await this.assertSessionOwnership(sessionId, user.id);
    await this.aiSessionService.endSession(
      sessionId,
      AiSessionOutcome.ABANDONED,
    );
  }

  @Post('session/:id/report')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ResponseMessage(
    MessageCodes.AI_REPORT_CREATED,
    'Issue reported successfully',
  )
  async reportSession(
    @Param('id') sessionId: string,
    @Body() dto: ReportSessionDto,
    @CurrentUser() user: { id: string },
  ) {
    await this.assertSessionOwnership(sessionId, user.id);
    await this.aiSessionService.reportSession(sessionId, dto?.note);
  }

  @Get('sessions')
  async listSessions(
    @Query() query: ListSessionsQueryDto,
    @CurrentUser() user: { id: string },
  ) {
    const page = query?.page ?? 1;
    const limit = Math.min(query?.limit ?? 20, 100);
    const result = await this.aiSessionService.listSessions(
      user.id,
      page,
      limit,
    );
    return { data: result.sessions, meta: { total: result.total } };
  }

  @Get('session/:id/messages')
  async getSessionMessages(
    @Param('id') sessionId: string,
    @CurrentUser() user: { id: string },
  ) {
    const result = await this.aiSessionService.getSessionMessages(
      sessionId,
      user.id,
    );
    if (!result)
      throw new NotFoundException(
        coded('AI.SESSION.NOT_FOUND', 'Session not found or access denied'),
      );
    return { data: result };
  }

  // ─── Private Helpers ───

  /** Only the profile id is used, for local tools. Health data stays here. */
  private async resolvePatientProfileId(userId: string): Promise<string> {
    try {
      const profile = await this.profileRepository.findFirstPatientProfile({
        where: { userId },
        select: { id: true },
      });
      return profile?.id ?? userId;
    } catch {
      return userId;
    }
  }

  private initSseHeaders(res: Response, sessionId: string): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Session-Id', sessionId);
  }

  private async assertSessionOwnership(
    sessionId: string,
    userId: string,
  ): Promise<void> {
    const owns = await this.aiSessionService.ownsSession(sessionId, userId);
    if (!owns)
      throw new ForbiddenException(
        coded('AI.SESSION.NOT_FOUND', 'Session not found or access denied'),
      );
  }
}
