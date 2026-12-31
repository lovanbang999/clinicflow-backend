import {
  Controller,
  Get,
  Inject,
  Module,
  NotFoundException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'src/common/decorators/public.decorator';
import { coded } from 'src/common/exceptions/coded';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  I_MESSAGE_SENDER,
  IMessageSender,
} from 'src/core/messages/message-sender';

/**
 * The inbox of the message simulator, to read the sign-in codes while
 * developing. It does not exist in production, nor with a real provider.
 */
@ApiTags('Development')
@Controller('dev/messages')
export class DevMessagesController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(I_MESSAGE_SENDER) private readonly sender: IMessageSender,
  ) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'What would have been sent' })
  list() {
    if (process.env.NODE_ENV === 'production' || this.sender.isReal) {
      throw new NotFoundException(coded('COMMON.NOT_FOUND', 'Not found'));
    }
    return this.prisma.simulatedMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}

@Module({ controllers: [DevMessagesController] })
export class DevMessagesModule {}
