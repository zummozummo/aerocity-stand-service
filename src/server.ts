import { createApp } from './app';
import { log } from './lib/log';

const port = Number(process.env.PORT ?? 8080);
const app = createApp();

log('-', `[deploy] aerocity-stands v1.4.2 started host=${process.env.HOSTNAME ?? 'local'} TZ=${process.env.TZ ?? '(unset)'} port=${port}`);

export default {
  port,
  fetch: app.fetch,
};
