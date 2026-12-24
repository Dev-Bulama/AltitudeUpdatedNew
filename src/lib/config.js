import path from 'node:path';

// Reads the environment once. Nothing here throws: a missing value must never
// stop the process from booting, because on hPanel that shows up as a bare 503.
// Found by location, not by working directory, which the host chooses.
try { process.loadEnvFile(path.resolve(import.meta.dirname, '../../.env')); } catch { /* no .env file: normal in production */ }

const env = process.env;
export const config = {
  isProduction: env.NODE_ENV === 'production',
  // Left as given: some hosts pass a socket path rather than a number.
  port: env.PORT || 3000,
  maintenance: env.MAINTENANCE === '1',
  appUrl: (env.APP_URL || '').replace(/\/+$/, ''),
};
