import 'dotenv/config';
import { simulatorConfig } from '../config/connections.config';
import { startSimulator } from './server';

void startSimulator({
  port: Number(process.env.SIMULATOR_PORT) || 4010,
  host: process.env.SIMULATOR_HOST,
  secret: simulatorConfig().secret,
  stateFile: process.env.SIMULATOR_FILE || 'storage/simulator.json',
}).then(({ url }) => {
  console.log(`Simulator of the outside systems on ${url}`);
});
