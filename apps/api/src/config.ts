export interface Config {
  production: boolean;
  databaseUrl: string;
  jwtSecret: Uint8Array;
  encryptionKey: Buffer;
  port: number;
  webUrl: string;
  allowedOrigins: readonly string[];
  trustProxyHops: number;
  email: { provider: 'console' | 'resend' | 'smtp'; from: string; resendApiKey: string; smtpUrl: string };
  scanner: { url: string; secret: string; costPerScanUsd: number };
  superAdmin: { email: string; password: string } | null;
  rateLimits: { global: number; auth: number; login: number; scan: number; signals: number };
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`Missing env var ${name}. Run "pnpm setup:env" or set it in the host.`);
    return value;
  };

  const jwtSecret = required('JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');
  const encryptionKey = Buffer.from(required('ENCRYPTION_KEY'), 'base64');
  if (encryptionKey.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes, base64 encoded.');

  const provider = (env.EMAIL_PROVIDER || 'console') as Config['email']['provider'];
  if (!['console', 'resend', 'smtp'].includes(provider)) throw new Error('EMAIL_PROVIDER must be console, resend or smtp.');
  const databaseUrl = env.DATABASE_URL || 'pglite://./.data/pg';
  if (production && provider === 'console') throw new Error('EMAIL_PROVIDER=console is not allowed in production.');
  if (production && databaseUrl.startsWith('pglite:')) throw new Error('Embedded PGlite is not allowed in production.');

  return Object.freeze({
    production,
    databaseUrl,
    jwtSecret: new TextEncoder().encode(jwtSecret),
    encryptionKey,
    port: Number(env.PORT || 3000),
    webUrl: (env.WEB_URL || 'http://localhost:5173').replace(/\/$/, ''),
    allowedOrigins: Object.freeze([
      ...(env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:5174,app://sos,app://sos-mobile').split(',').map((o) => o.trim()),
      // The browser phone simulator (`pnpm mobile:sim`), never in production.
      ...(production ? [] : ['http://localhost:8081'])
    ]),
    trustProxyHops: Number(env.TRUST_PROXY_HOPS || 0),
    email: Object.freeze({
      provider,
      from: env.EMAIL_FROM || 'SOS Animal <no-reply@example.org>',
      resendApiKey: provider === 'resend' ? required('RESEND_API_KEY') : '',
      smtpUrl: provider === 'smtp' ? required('SMTP_URL') : ''
    }),
    scanner: Object.freeze({
      url: env.SCANNER_URL || 'http://localhost:8000',
      secret: required('SCANNER_SHARED_SECRET'),
      costPerScanUsd: Number(env.AI_COST_PER_SCAN_USD || 0.03)
    }),
    superAdmin: env.SUPER_ADMIN_EMAIL && env.SUPER_ADMIN_PASSWORD ? { email: env.SUPER_ADMIN_EMAIL, password: env.SUPER_ADMIN_PASSWORD } : null,
    rateLimits: Object.freeze({ global: 300, auth: 30, login: 10, scan: 10, signals: 30 }),
    logLevel: env.LOG_LEVEL || 'info'
  });
}
