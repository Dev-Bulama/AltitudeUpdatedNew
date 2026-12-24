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
  database: env.DB_HOST && env.DB_NAME && env.DB_USER ? { host: env.DB_HOST, port: Number(env.DB_PORT) || 3306, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD || '' } : null,
  mail: env.SMTP_HOST && env.MAIL_FROM ? { host: env.SMTP_HOST, port: Number(env.SMTP_PORT) || 465, user: env.SMTP_USER || '', pass: env.SMTP_PASSWORD || '', from: env.MAIL_FROM } : null,
  encryptionKey: (env.ENCRYPTION_KEY || '').length >= 32 ? env.ENCRYPTION_KEY : '',
  cronSecret: (env.CRON_SECRET || '').length >= 20 ? env.CRON_SECRET : '',
  setupToken: (env.SETUP_TOKEN || '').length >= 20 ? env.SETUP_TOKEN : '',
  proxies: /^[0-5]$/.test(env.TRUST_PROXY || '') ? Number(env.TRUST_PROXY) : 1,
  storagePath: env.STORAGE_PATH || '',
  storageDriver: (env.STORAGE_DRIVER || '').trim().toLowerCase(),
  s3: /^https?:\/\/[^/]+/.test(env.S3_ENDPOINT || '') && env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY ? { endpoint: env.S3_ENDPOINT.trim().replace(/\/+$/, ''), region: env.S3_REGION || 'us-east-1', bucket: env.S3_BUCKET, key: env.S3_ACCESS_KEY, secret: env.S3_SECRET_KEY } : null,
  appUrl: (env.APP_URL || '').replace(/\/+$/, ''),
};
