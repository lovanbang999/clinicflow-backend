import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { OneOf } from 'src/common/dto/fields';
import { coded } from 'src/common/exceptions/coded';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { CONNECTIONS, providerOf } from 'src/config/connections.config';
import type { Connection } from 'src/config/connections.config';
import { callSimulator } from 'src/core/connections/simulated-providers';
import { ConnectionsService } from './connections.service';

const MAX_FILE = 10 * 1024 * 1024;

@ApiTags('Connections')
@ApiBearerAuth('access-token')
@Controller('connections')
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get()
  @RequirePermission('settings.edit')
  @ApiOperation({ summary: 'Outside systems, and what did not get there' })
  overview() {
    return this.connections.overview();
  }

  @Post('jobs/:id/retry')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('settings.edit', 'emr.sign', 'invoice.edit')
  @ApiOperation({ summary: 'Send again now' })
  retry(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: Express.User,
  ) {
    return this.connections.retry(id, user);
  }

  @Post('check-document')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('emr.read')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Was this PDF changed after it was signed?' })
  check(@UploadedFile() file?: Express.Multer.File) {
    return this.connections.checkDocument(file?.buffer);
  }
}

const SERVICES: Record<string, Connection | 'MESSAGE'> = {
  prescriptions: 'PRESCRIPTION',
  signatures: 'SIGNATURE',
  invoices: 'INVOICE',
  messages: 'MESSAGE',
  zalo: 'MESSAGE',
  payments: 'PAYMENT',
};
const MODES = ['ok', 'slow', 'error', 'duplicate', 'refuse'];

export class SimulatorModeDto {
  @OneOf(Object.keys(SERVICES))
  service: string;

  @OneOf(MODES)
  mode: string;
}

/** Makes the simulated systems fail on purpose. Not there in production. */
@ApiTags('Development')
@Controller('dev/simulator')
export class DevSimulatorController {
  @Get()
  @Public()
  @ApiOperation({ summary: 'How each simulated system behaves' })
  state() {
    this.requireSimulator();
    return this.control({ method: 'GET', timeoutMs: 3_000 });
  }

  @Put()
  @Public()
  @ApiOperation({ summary: 'Let one of them be slow, fail or refuse' })
  change(@Body() dto: SimulatorModeDto) {
    this.requireSimulator();
    return this.control({ method: 'PUT', body: { ...dto } });
  }

  /**
   * As a list: a field called "invoices" is taken out for strangers. Without
   * what never gets to the simulator: its switch would do nothing.
   */
  private async control(options: Parameters<typeof callSimulator>[1]) {
    const { modes, log } = await callSimulator<{
      modes: Record<string, string>;
      log: object[];
    }>('/control', options);
    return {
      modes: Object.entries(modes)
        .filter(([service]) => this.isSimulated(service))
        .map(([service, mode]) => ({ service, mode })),
      log,
    };
  }

  private isSimulated(service: string) {
    const name = SERVICES[service];
    // "simulator" are messages inside this app
    return providerOf(name) === (name === 'MESSAGE' ? 'server' : 'simulator');
  }

  private requireSimulator() {
    const isUsed =
      CONNECTIONS.some((name) => providerOf(name) === 'simulator') ||
      providerOf('MESSAGE') === 'server';
    if (process.env.NODE_ENV === 'production' || !isUsed) {
      throw new NotFoundException(coded('COMMON.NOT_FOUND', 'Not found'));
    }
  }
}
