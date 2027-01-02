import { Global, Module } from '@nestjs/common';
import { providerOf } from 'src/config/connections.config';
import { PrismaModule } from '../database/prisma/prisma.module';
import { PrismaService } from '../database/prisma/prisma.service';
import { I_MESSAGE_SENDER, IMessageSender } from './message-sender';
import { ServerSender } from './server-sender';
import { SimulatedSender } from './simulated-sender';
import { UnconnectedSender } from './unconnected-sender';

/** A real provider gets a name and a line here. */
const SENDERS: Record<string, (prisma: PrismaService) => IMessageSender> = {
  simulator: (prisma) => new SimulatedSender(prisma),
  server: (prisma) => new ServerSender(prisma),
  none: () => new UnconnectedSender(),
};

/** MESSAGE_PROVIDER: "simulator" (inside this app), "server" or "none". */
@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: I_MESSAGE_SENDER,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => {
        const name = providerOf('MESSAGE');
        const make = SENDERS[name];
        if (!make) throw new Error(`MESSAGE_PROVIDER: there is no "${name}"`);
        return make(prisma);
      },
    },
  ],
  exports: [I_MESSAGE_SENDER],
})
export class MessagesModule {}
