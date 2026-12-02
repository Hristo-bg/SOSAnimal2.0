import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { OBLASTS, POLICIES } from '@sos/shared';
import { currentPolicyVersion, loadPrincipal, rlsContext, type Deps } from '../context';
import { sha256 } from '../crypto';
import { SYSTEM } from '../db';
import { organizations, policyVersions, wsTickets } from '../db/schema';
import { HttpError, cached } from '../http';

export function publicRoutes(app: FastifyInstance, deps: Deps) {
  const { config, db, hub, mailer } = deps;

  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/ready', async (request, reply) => {
    try {
      await db.ping();
      return { status: 'ready' };
    } catch (error) {
      request.log.error({ err: error }, 'readiness check failed');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  app.get('/public/oblasts', async (request, reply) => cached(request, reply, { items: OBLASTS }, 86_400));

  app.get('/public/stats', async (request, reply) => {
    const stats = await db.withCtx(SYSTEM, async (tx) => {
      const signals = await tx.execute<{ total: number; resolved: number }>(sql`select total, resolved from v_public_stats`);
      const orgs = await tx.execute<{ n: number }>(sql`select count(*)::int as n from organizations where status = 'verified'`);
      return { ...signals.rows[0]!, verifiedOrgs: orgs.rows[0]!.n };
    });
    return cached(request, reply, stats, 60);
  });

  app.get('/public/orgs', async (request, reply) => {
    const items = await db.withCtx(SYSTEM, (tx) =>
      tx
        .select({ id: organizations.id, name: organizations.name, kind: organizations.kind, oblast: organizations.oblast, city: organizations.city, phone: organizations.phone })
        .from(organizations)
        .where(eq(organizations.status, 'verified'))
        .orderBy(organizations.oblast, organizations.name)
        .limit(500)
    );
    return cached(request, reply, { items }, 300);
  });

  app.get('/public/policies', async (request, reply) => {
    const body = await db.withCtx(SYSTEM, async (tx) => {
      const version = await currentPolicyVersion(tx);
      const [row] = await tx.select().from(policyVersions).where(eq(policyVersions.version, version));
      return {
        version,
        rules: { bg: row!.summaryBg.split('\n'), en: row!.summaryEn.split('\n') },
        documents: { bg: POLICIES.bg.documents, en: POLICIES.en.documents }
      };
    });
    return cached(request, reply, body, 60);
  });

  if (!config.production && config.email.provider === 'console') {
    app.get('/dev/outbox', async () => ({ items: mailer.outbox }));
  }

  app.get<{ Querystring: { ticket?: string } }>(
    '/ws',
    {
      websocket: true,
      preValidation: async (request) => {
        const origin = request.headers.origin;
        if (!origin || !config.allowedOrigins.includes(origin)) throw new HttpError(403, 'forbidden');
        const ticket = request.query.ticket;
        if (!ticket || ticket.length > 100) throw new HttpError(401, 'unauthorized');
        const [used] = await db.withCtx(SYSTEM, (tx) =>
          tx
            .update(wsTickets)
            .set({ consumedAt: new Date() })
            .where(and(eq(wsTickets.tokenHash, sha256(ticket)), isNull(wsTickets.consumedAt), gt(wsTickets.expiresAt, new Date())))
            .returning({ userId: wsTickets.userId })
        );
        if (!used) throw new HttpError(401, 'unauthorized');
        const principal = await loadPrincipal(db, used.userId);
        if (!principal?.emailVerified || principal.policyRequired) throw new HttpError(403, 'forbidden');
        request.principal = principal;
      }
    },
    (socket, request) => {
      const user = request.principal!;
      const remove = hub.add({
        userId: user.id,
        role: user.role,
        orgId: rlsContext(user).orgId ?? null,
        send: (data) => socket.send(data),
        close: () => socket.close()
      });
      // Keeps proxies from dropping an idle connection.
      const ping = setInterval(() => socket.ping(), 30_000);
      socket.on('close', () => {
        clearInterval(ping);
        remove();
      });
    }
  );
}
