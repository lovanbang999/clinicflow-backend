import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { LabFilesService } from './lab-files.service';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';

@ApiTags('lab-files')
@Controller('lab-files')
@ApiBearerAuth('JWT-auth')
export class LabFilesController {
  constructor(private readonly labFilesService: LabFilesService) {}

  @Get(':name')
  @RequirePermission('result.read', 'care.self')
  // One result can hold many images, and the whole clinic shares one IP address.
  @Throttle({
    short: { limit: 50, ttl: 1000 },
    medium: { limit: 600, ttl: 60000 },
  })
  @ApiOperation({ summary: 'Read a lab result file the user may view' })
  async getFile(
    @Param('name') name: string,
    @CurrentUser() user: Express.User,
    @Res() res: Response,
  ) {
    const { content, contentType } = await this.labFilesService.getFile(
      name,
      user,
    );
    res.set({
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    });
    res.send(content);
  }
}
