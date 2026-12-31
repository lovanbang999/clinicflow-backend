import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaModule } from '../database/prisma/prisma.module';
import { I_MESSAGE_SENDER } from './message-sender';
import { SimulatedSender } from './simulated-sender';
import { UnconnectedSender } from './unconnected-sender';

/** MESSAGE_PROVIDER: "simulator" (default) or "none" until a real one is added. */
@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    SimulatedSender,
    UnconnectedSender,
    {
      provide: I_MESSAGE_SENDER,
      inject: [ConfigService, SimulatedSender, UnconnectedSender],
      useFactory: (
        config: ConfigService,
        simulator: SimulatedSender,
        none: UnconnectedSender,
      ) =>
        config.get<string>('MESSAGE_PROVIDER', 'simulator') === 'simulator'
          ? simulator
          : none,
    },
  ],
  exports: [I_MESSAGE_SENDER],
})
export class MessagesModule {}
