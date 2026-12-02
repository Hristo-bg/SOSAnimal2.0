import compress from '@fastify/compress';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import websocket from '@fastify/websocket';
import { eq } from 'drizzle-orm';
import Fastify, { type FastifyError } from 'fastify';
import { ZodError } from 'zod';
import { LIMITS, canonicalize } from '@sos/shared';
import type { Config } from './config';
import type { Deps, Principal } from './context';
import { hashPassword, sha256 } from './crypto';
import { SYSTEM, openDb } from './db';
import { users } from './db/schema';
import { createMailer } from './email';
import { HttpError, createLimiter, stripPoisonKeys, trustProxies } from './http';
import { createHub } from './realtime';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { publicRoutes } from './routes/public';
import { signalRoutes } from './routes/signals';
import { remoteScanner, type Scanner } from './scanner';

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

async function ensureSuperAdmin({ db, config }: Deps) {
  if (!config.superAdmin) return;
  const email = canonicalize(config.superAdmin.email)!;
  if (config.superAdmin.password.length < LIMITS.passwordMinBytes) throw new Error('SUPER_ADMIN_PASSWORD is too short.');
  const passwordHash = await hashPassword(config.superAdmin.password);
  const name = `Administrator ${sha256(email).slice(0, 6)}`;
  const created = await db.withCtx(SYSTEM, (tx) =>
    tx
      .insert(users)
      // No accepted policy yet, so the first sign-in goes through the rules screen like everyone else.
      .values({ emailNormalized: email, displayName: name, displayNameNormalized: name.toLowerCase(), passwordHash, role: 'super_admin', emailVerifiedAt: new Date() })
      .onConflictDoNothing({ target: users.emailNormalized })
      .returning({ id: users.id })
  );
  if (created.length) return;
  const [existing] = await db.withCtx(SYSTEM, (tx) => tx.select({ role: users.role }).from(users).where(eq(users.emailNormalized, email)));
  if (existing?.role !== 'super_admin') console.warn('SUPER_ADMIN_EMAIL belongs to an ordinary account; no administrator was created.');
}

export async function buildApp(config: Config, overrides: { scanner?: Scanner; logger?: boolean | object } = {}) {
  const app = Fastify({
    logger:
      overrides.logger === false
        ? false
        : {
            level: config.logLevel,
            redact: {
              paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-scanner-secret"]', '*.password', '*.token', '*.refreshToken', '*.accessToken', '*.email', '*.contactPhone', '*.totp'],
              censor: '[redacted]'
            },
            // The query string is dropped: it carries the WebSocket ticket.
            serializers: { req: (req: { method: string; url: string; ip: string }) => ({ method: req.method, url: req.url.split('?')[0], ip: req.ip }) },
            ...(typeof overrides.logger === 'object' ? overrides.logger : {})
          },
    // Never trust X-Forwarded-For beyond the known number of proxies.
    trustProxy: config.trustProxyHops > 0 ? trustProxies(config.trustProxyHops) : false,
    bodyLimit: LIMITS.jsonBodyBytes,
    // Bounds on slow or abusive connections (see docs/operations.md for CVE-2023-44487).
    connectionTimeout: 30_000,
    requestTimeout: 30_000,
    keepAliveTimeout: 65_000,
    maxRequestsPerSocket: 1000,
    http: { insecureHTTPParser: false },
    onProtoPoisoning: 'remove',
    onConstructorPoisoning: 'remove'
  });

  const db = await openDb(config.databaseUrl);
  const deps: Deps = {
    config,
    db,
    mailer: createMailer(config.email),
    scanner: overrides.scanner ?? remoteScanner(config.scanner),
    hub: createHub(),
    limit: createLimiter()
  };
  await ensureSuperAdmin(deps);

  await app.register(cors, {
    origin: [...config.allowedOrigins],
    methods: ['GET', 'POST', 'PUT'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key'],
    maxAge: 600
  });
  await app.register(compress, { global: true, threshold: 1024, encodings: ['br', 'gzip'] });
  await app.register(multipart, { limits: { fileSize: LIMITS.maxUploadBytes, files: 1, fields: 0, parts: 1 } });
  await app.register(websocket, { options: { maxPayload: 1024 } });

  app.addHook('onRequest', async (request, reply) => {
    reply.headers({
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      ...(config.production ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {})
    });
    if (request.url !== '/health' && request.url !== '/ready') deps.limit(`global:${request.ip}`, config.rateLimits.global);
  });

  app.addHook('preValidation', async (request) => {
    if (request.body && typeof request.body === 'object' && !request.isMultipart()) request.body = stripPoisonKeys(request.body);
  });

  app.setErrorHandler((error: FastifyError & { cause?: { code?: string } }, request, reply) => {
    if (error instanceof HttpError) {
      if (error.extra?.retryAfter) reply.header('retry-after', String(error.extra.retryAfter));
      return reply.code(error.statusCode).send({ error: error.code, ...error.extra });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'validation', fields: [...new Set(error.issues.map((i) => i.path.join('.')))] });
    }
    // Postgres unique violation, possibly wrapped by Drizzle.
    if (error.code === '23505' || error.cause?.code === '23505') return reply.code(409).send({ error: 'already_registered' });
    if (error.code === 'FST_REQ_FILE_TOO_LARGE' || error.statusCode === 413) return reply.code(413).send({ error: 'too_large' });
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).send({ error: 'validation' });
    // Database errors carry the query parameters (emails, hashes) in their message: log the driver's cause instead.
    const cause = error.cause as { code?: string; message?: string } | undefined;
    request.log.error(cause ? { code: cause.code, reason: cause.message } : { err: error }, 'unhandled error');
    return reply.code(500).send({ error: 'internal', ...(config.production ? {} : { message: error.message }) });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));

  publicRoutes(app, deps);
  authRoutes(app, deps);
  signalRoutes(app, deps);
  adminRoutes(app, deps);

  app.addHook('onClose', async () => db.close());
  return { app, deps };
}
