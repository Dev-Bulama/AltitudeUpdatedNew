// Entry file. hPanel may load this with require(), which Node only allows for
// an ES module that has no top-level await anywhere in its import graph.
// Keep it that way. `npm run check:deploy` tests it.
import { app } from './src/app.js';
import { config } from './src/lib/config.js';
import { ready } from './src/lib/store.js';

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

const server = app.listen(config.port, (err) => {
  if (err) { console.error('Could not start:', err.message); process.exit(1); }
  console.log(`Altitude Within is listening on ${config.port}`);
  ready().catch((e) => console.error('The database is not answering yet:', e.code || e.message));
});
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 8000).unref(); });
}
