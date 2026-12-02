import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  acceptPolicySchema,
  canonicalize,
  emailOnlySchema,
  emptySchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  tokenSchema,
  totpSchema,
  type Locale
} from '@sos/shared';
import { audit, authenticate, currentPolicyVersion, loadPrincipal, rlsContext, type Deps } from '../context';
import { decrypt, encrypt, hashPassword, matchTotp, newToken, newTotpSecret, sha256, signAccessToken, verifyPassword } from '../crypto';
import { SYSTEM, type Tx } from '../db';
import { emailTokens, organizations, refreshTokens, users, wsTickets } from '../db/schema';
import { verificationMail } from '../email';
import { HttpError } from '../http';

const MINUTE = 60_000;
const VERIFY_TTL = 30 * MINUTE;
const REFRESH_TTL = 30 * 24 * 60 * MINUTE;

export function authRoutes(app: FastifyInstance, deps: Deps) {
  const { config, db, mailer, limit } = deps;
  const throttle = (request: FastifyRequest) => limit(`auth:${request.ip}`, config.rateLimits.auth);

  async function issueVerification(tx: Tx, userId: string) {
    const token = newToken();
    // A new link replaces any older one.
    await tx.delete(emailTokens).where(eq(emailTokens.userId, userId));
    await tx.insert(emailTokens).values({ tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + VERIFY_TTL) });
    return `${config.webUrl}/#/verify?token=${token}`;
  }

  const deliver = (request: FastifyRequest, to: string, name: string, link: string, locale: Locale) =>
    mailer.send(verificationMail(to, name, link, locale)).catch((error) => request.log.error({ err: error }, 'verification email failed'));

  async function issueSession(tx: Tx, userId: string, familyId: string = randomUUID()) {
    const refreshToken = newToken();
    await tx.insert(refreshTokens).values({ tokenHash: sha256(refreshToken), userId, familyId, expiresAt: new Date(Date.now() + REFRESH_TTL) });
    return { accessToken: await signAccessToken(userId, config.jwtSecret), refreshToken };
  }

  app.post('/auth/register', async (request, reply) => {
    throttle(request);
    const input = registerSchema.parse(request.body);
    const passwordHash = await hashPassword(input.password);
    const nameKey = canonicalize(input.displayName)!;

    const created = await db.withCtx(SYSTEM, async (tx) => {
      if (input.policyVersion !== (await currentPolicyVersion(tx))) throw new HttpError(409, 'policy_required');

      // An unverified account older than its link is abandoned; free its email, name and pending organisation.
      const stale = await tx
        .delete(users)
        .where(
          and(
            or(eq(users.emailNormalized, input.email), eq(users.displayNameNormalized, nameKey)),
            isNull(users.emailVerifiedAt),
            // No live verification link left.
            sql`not exists (select 1 from email_tokens e where e.user_id = ${users.id} and e.expires_at > now())`
          )
        )
        .returning({ orgId: users.orgId });
      for (const { orgId } of stale) {
        if (orgId) await tx.delete(organizations).where(and(eq(organizations.id, orgId), eq(organizations.status, 'pending')));
      }

      // Every conflict that is reported is checked before the email, so the answer never depends on whether it exists.
      const [sameName] = await tx.select({ id: users.id }).from(users).where(and(eq(users.displayNameNormalized, nameKey), ne(users.emailNormalized, input.email)));
      if (sameName) throw new HttpError(409, 'already_registered');
      const org = input.organization;
      if (org) {
        const [sameOrg] = await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(or(eq(organizations.eik, org.eik), eq(organizations.nameNormalized, canonicalize(org.name)!)));
        if (sameOrg) throw new HttpError(409, 'already_registered');
      }
      const [sameEmail] = await tx.select({ id: users.id }).from(users).where(eq(users.emailNormalized, input.email));
      if (sameEmail) return null;

      let orgId: string | null = null;
      if (org) {
        const [row] = await tx
          .insert(organizations)
          .values({ ...org, nameNormalized: canonicalize(org.name)! })
          .returning({ id: organizations.id });
        orgId = row!.id;
      }

      const [user] = await tx
        .insert(users)
        .values({
          emailNormalized: input.email,
          displayName: input.displayName,
          displayNameNormalized: nameKey,
          passwordHash,
          role: orgId ? 'org_admin' : 'citizen',
          orgId,
          locale: input.locale,
          acceptedPolicyVersion: input.policyVersion,
          acceptedAt: new Date()
        })
        .returning({ id: users.id });
      await audit(tx, request, user!.id, 'user.registered', user!.id, { policyVersion: input.policyVersion });
      return { link: await issueVerification(tx, user!.id) };
    });

    if (created) void deliver(request, input.email, input.displayName, created.link, input.locale);
    return reply.code(202).send({ ok: true });
  });

  app.post('/auth/resend-verification', async (request, reply) => {
    throttle(request);
    const { email } = emailOnlySchema.parse(request.body);
    limit(`resend:${email}`, 3, 15 * MINUTE);
    const pending = await db.withCtx(SYSTEM, async (tx) => {
      const [user] = await tx
        .select({ id: users.id, name: users.displayName, locale: users.locale })
        .from(users)
        .where(and(eq(users.emailNormalized, email), isNull(users.emailVerifiedAt)));
      return user ? { ...user, link: await issueVerification(tx, user.id) } : null;
    });
    if (pending) void deliver(request, email, pending.name, pending.link, pending.locale === 'en' ? 'en' : 'bg');
    return reply.code(202).send({ ok: true });
  });

  app.post('/auth/verify-email', async (request) => {
    throttle(request);
    const { token } = tokenSchema.parse(request.body);
    await db.withCtx(SYSTEM, async (tx) => {
      // Single use and TTL are enforced by one atomic statement.
      const [used] = await tx
        .update(emailTokens)
        .set({ consumedAt: new Date() })
        .where(and(eq(emailTokens.tokenHash, sha256(token)), isNull(emailTokens.consumedAt), gt(emailTokens.expiresAt, new Date())))
        .returning({ userId: emailTokens.userId });
      if (!used) throw new HttpError(400, 'invalid_token');
      await tx.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, used.userId));
      await audit(tx, request, used.userId, 'user.email_verified', used.userId);
    });
    return { ok: true };
  });

  app.post('/auth/login', async (request) => {
    throttle(request);
    const input = loginSchema.parse(request.body);
    limit(`login:${input.email}`, config.rateLimits.login, 15 * MINUTE);

    const user = await db.withCtx(SYSTEM, async (tx) => (
      await tx
        .select({
          id: users.id,
          passwordHash: users.passwordHash,
          emailVerifiedAt: users.emailVerifiedAt,
          totpEnabled: users.totpEnabled,
          totpSecretEnc: users.totpSecretEnc,
          totpLockedUntil: users.totpLockedUntil
        })
        .from(users)
        .where(eq(users.emailNormalized, input.email))
    )[0]);
    if (!(await verifyPassword(user?.passwordHash, input.password)) || !user) throw new HttpError(401, 'invalid_credentials');
    if (!user.emailVerifiedAt) throw new HttpError(403, 'email_unverified');

    if (user.totpEnabled) {
      if (user.totpLockedUntil && user.totpLockedUntil > new Date()) throw new HttpError(429, 'locked');
      if (!input.totp) throw new HttpError(401, 'totp_required');
      await consumeTotp(user.id, user.totpSecretEnc!, input.totp);
    }

    const session = await db.withCtx(SYSTEM, async (tx) => {
      await audit(tx, request, user.id, 'user.login', user.id);
      return issueSession(tx, user.id);
    });
    return { ...session, user: await loadPrincipal(db, user.id) };
  });

  /** A code works once: its time step must be newer than the last used one. Five misses lock for 15 minutes. */
  async function consumeTotp(userId: string, secretEnc: string, code: string) {
    const step = matchTotp(decrypt(secretEnc, config.encryptionKey, userId), code);
    const accepted = await db.withCtx(SYSTEM, async (tx) => {
      if (step !== null) {
        const rows = await tx
          .update(users)
          .set({ lastUsedTotpStep: step, totpFailures: 0, totpLockedUntil: null })
          .where(
            and(
              eq(users.id, userId),
              or(isNull(users.lastUsedTotpStep), lt(users.lastUsedTotpStep, step)),
              // Parallel guesses that passed the first check still cannot succeed once locked.
              or(isNull(users.totpLockedUntil), lt(users.totpLockedUntil, new Date()))
            )
          )
          .returning({ id: users.id });
        if (rows.length) return true;
      }
      await tx.execute(sql`update users set
        totp_locked_until = case when totp_failures + 1 >= 5 then now() + interval '15 minutes' else totp_locked_until end,
        totp_failures = case when totp_failures + 1 >= 5 then 0 else totp_failures + 1 end
        where id = ${userId}`);
      return false;
    });
    // Thrown outside the transaction so the failure count is committed.
    if (!accepted) throw new HttpError(401, 'totp_invalid');
  }

  app.post('/auth/refresh', async (request) => {
    throttle(request);
    const { refreshToken } = refreshSchema.parse(request.body);
    const hash = sha256(refreshToken);
    const session = await db.withCtx(SYSTEM, async (tx) => {
      const [current] = await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.tokenHash, hash), isNull(refreshTokens.revokedAt), gt(refreshTokens.expiresAt, new Date())))
        .returning({ userId: refreshTokens.userId, familyId: refreshTokens.familyId });
      if (current) return issueSession(tx, current.userId, current.familyId);
      // A rotated token presented again means it was copied: end the whole family.
      const [seen] = await tx.select({ familyId: refreshTokens.familyId }).from(refreshTokens).where(eq(refreshTokens.tokenHash, hash));
      if (seen) await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.familyId, seen.familyId));
      return null;
    });
    if (!session) throw new HttpError(401, 'unauthorized');
    return session;
  });

  app.post('/auth/logout', async (request) => {
    throttle(request);
    const { refreshToken } = refreshSchema.parse(request.body);
    await db.withCtx(SYSTEM, async (tx) => {
      const [row] = await tx.select({ familyId: refreshTokens.familyId }).from(refreshTokens).where(eq(refreshTokens.tokenHash, sha256(refreshToken)));
      if (row) await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.familyId, row.familyId));
    });
    return { ok: true };
  });

  app.get('/auth/me', async (request) => authenticate(deps, request));

  app.post('/auth/accept-policy', async (request) => {
    const user = await authenticate(deps, request);
    const { version } = acceptPolicySchema.parse(request.body);
    await db.withCtx(rlsContext(user), async (tx) => {
      if (version !== (await currentPolicyVersion(tx))) throw new HttpError(409, 'policy_required');
      await tx.update(users).set({ acceptedPolicyVersion: version, acceptedAt: new Date() }).where(eq(users.id, user.id));
      await audit(tx, request, user.id, 'policy.accepted', version);
    });
    return loadPrincipal(db, user.id);
  });

  app.post('/auth/2fa/setup', async (request) => {
    const user = await authenticate(deps, request);
    emptySchema.parse(request.body ?? {});
    if (user.totpEnabled) throw new HttpError(403, 'forbidden');
    const secret = newTotpSecret();
    await db.withCtx(rlsContext(user), (tx) =>
      tx.update(users).set({ totpSecretEnc: encrypt(secret, config.encryptionKey, user.id) }).where(eq(users.id, user.id))
    );
    return { secret, uri: `otpauth://totp/SOS%20Animal:${encodeURIComponent(user.email)}?secret=${secret}&issuer=SOS%20Animal` };
  });

  app.post('/auth/2fa/enable', async (request) => {
    const user = await authenticate(deps, request);
    throttle(request);
    const { code } = totpSchema.parse(request.body);
    const [row] = await db.withCtx(rlsContext(user), (tx) =>
      tx.select({ secret: users.totpSecretEnc, locked: users.totpLockedUntil }).from(users).where(eq(users.id, user.id))
    );
    if (!row?.secret) throw new HttpError(400, 'validation');
    if (row.locked && row.locked > new Date()) throw new HttpError(429, 'locked');
    await consumeTotp(user.id, row.secret, code);
    await db.withCtx(rlsContext(user), async (tx) => {
      await tx.update(users).set({ totpEnabled: true }).where(eq(users.id, user.id));
      await audit(tx, request, user.id, 'user.2fa_enabled', user.id);
    });
    return { ok: true };
  });

  // The WebSocket handshake cannot carry a bearer header from a browser, and cookies are never used.
  app.post('/auth/ws-ticket', async (request) => {
    const user = await authenticate(deps, request);
    emptySchema.parse(request.body ?? {});
    const ticket = newToken();
    await db.withCtx(SYSTEM, (tx) => tx.insert(wsTickets).values({ tokenHash: sha256(ticket), userId: user.id, expiresAt: new Date(Date.now() + MINUTE) }));
    return { ticket };
  });
}
