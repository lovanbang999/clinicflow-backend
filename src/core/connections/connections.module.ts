import { Global, Module, Type } from '@nestjs/common';
import { Connection, providerOf } from 'src/config/connections.config';
import {
  I_INVOICE_PROVIDER,
  I_PAYMENT_PROVIDER,
  I_PRESCRIPTION_GATEWAY,
  I_SIGNATURE_PROVIDER,
} from './providers';
import {
  SimulatedInvoices,
  SimulatedPayments,
  SimulatedPrescriptions,
  SimulatedSignatures,
} from './simulated-providers';

/** A real provider gets a name and a line here. "none": the service is null. */
const PROVIDERS: Record<
  Connection,
  { token: symbol; classes: Record<string, Type<unknown>> }
> = {
  PRESCRIPTION: {
    token: I_PRESCRIPTION_GATEWAY,
    classes: { simulator: SimulatedPrescriptions },
  },
  SIGNATURE: {
    token: I_SIGNATURE_PROVIDER,
    classes: { simulator: SimulatedSignatures },
  },
  INVOICE: {
    token: I_INVOICE_PROVIDER,
    classes: { simulator: SimulatedInvoices },
  },
  PAYMENT: {
    token: I_PAYMENT_PROVIDER,
    classes: { simulator: SimulatedPayments },
  },
};

const providers = Object.entries(PROVIDERS).map(
  ([connection, { token, classes }]) => ({
    provide: token,
    useFactory: () => {
      const name = providerOf(connection as Connection);
      if (name === 'none') return null;
      const Provider = classes[name];
      if (!Provider) {
        throw new Error(`${connection}_PROVIDER: there is no "${name}"`);
      }
      return new Provider();
    },
  }),
);

/** Which outside systems this clinic is connected to. */
@Global()
@Module({ providers, exports: providers.map(({ provide }) => provide) })
export class ConnectionProvidersModule {}
