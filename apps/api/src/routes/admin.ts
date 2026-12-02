import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { aiSettingsSchema, emailOnlySchema, listSchema, orgReviewSchema, policyPublishSchema, rejectSignalSchema } from '@sos/shared';
import { audit, currentPolicyVersion, requireMember, requireSuperAdmin, rlsContext, type Deps } from '../context';
import { SYSTEM } from '../db';
import { auditLogs, organizations, policyVersions, rescueLogs, signals, systemSettings, users } from '../db/schema';
import { HttpError, decodeCursor, encodeCursor, uuidParam } from '../http';

const ORG_STATUSES = ['pending', 'verified', 'rejected', 'suspended'] as const;

const newer = (a: string, b: string) => {
  const [aMajor, aMinor] = a.split('.').map(Number);
  const [bMajor, bMinor] = b.split('.').map(Number);
  return aMajor! > bMajor! || (aMajor === bMajor && aMinor! > bMinor!);
};

export function adminRoutes(app: FastifyInstance, deps: Deps) {
  const { db, hub } = deps;

  app.get<{ Querystring: { status?: string } }>('/admin/orgs', async (request) => {
    const user = await requireSuperAdmin(deps, request);
    const status = ORG_STATUSES.find((s) => s === request.query.status) ?? 'pending';
    // shortcut: capped at 200 per status; paginate when the directory outgrows it.
    const items = await db.withCtx(rlsContext(user), (tx) =>
      tx
        .select({
          id: organizations.id,
          name: organizations.name,
          eik: organizations.eik,
          kind: organizations.kind,
          oblast: organizations.oblast,
          city: organizations.city,
          phone: organizations.phone,
          createdAt: organizations.createdAt
        })
        .from(organizations)
        .where(eq(organizations.status, status))
        .orderBy(organizations.createdAt)
        .limit(200)
    );
    return { items };
  });

  app.post<{ Params: { id: string } }>('/admin/orgs/:id/review', async (request) => {
    const user = await requireSuperAdmin(deps, request);
    const { decision, eikChecked, note } = orgReviewSchema.parse(request.body);
    if (decision === 'verified' && !eikChecked) throw new HttpError(400, 'validation', { field: 'eikChecked' });
    const orgId = uuidParam(request.params.id);
    await db.withCtx(rlsContext(user), async (tx) => {
      const rows = await tx
        .update(organizations)
        .set({ status: decision, reviewNote: note, reviewedBy: user.id, reviewedAt: new Date() })
        .where(eq(organizations.id, orgId))
        .returning({ id: organizations.id });
      if (!rows.length) throw new HttpError(404, 'not_found');
      // A suspended or rejected organisation gives its open cases back to the queue.
      if (decision !== 'verified') {
        await tx
          .update(signals)
          .set({ status: 'PENDING', claimedByOrgId: null, claimedAt: null })
          .where(and(eq(signals.claimedByOrgId, orgId), sql`${signals.status} in ('CLAIMED', 'EN_ROUTE')`));
      }
      await audit(tx, request, user.id, `org.${decision}`, orgId, { eikChecked, note });
    });
    if (decision !== 'verified') hub.disconnectOrg(orgId);
    return { id: orgId, status: decision };
  });

  app.post<{ Params: { id: string } }>('/admin/signals/:id/reject', async (request) => {
    const user = await requireSuperAdmin(deps, request);
    const { reason } = rejectSignalSchema.parse(request.body);
    const id = uuidParam(request.params.id);
    const reporterId = await db.withCtx(rlsContext(user), async (tx) => {
      const [row] = await tx
        .update(signals)
        .set({ status: 'REJECTED' })
        .where(and(eq(signals.id, id), ne(signals.status, 'RESOLVED'), ne(signals.status, 'REJECTED')))
        .returning({ reporterId: signals.reporterId, orgId: signals.claimedByOrgId });
      if (!row) throw new HttpError(404, 'not_found');
      await tx.insert(rescueLogs).values({ signalId: id, userId: user.id, status: 'REJECTED', note: reason });
      await audit(tx, request, user.id, 'signal.rejected', id, { reason });
      return row.reporterId;
    });
    hub.signalChanged({ id, status: 'REJECTED', reporterId });
    return { id, status: 'REJECTED' };
  });

  app.get('/admin/audit', async (request) => {
    const user = await requireSuperAdmin(deps, request);
    const query = listSchema.parse(request.query);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await db.withCtx(rlsContext(user), (tx) =>
      tx
        .select({ id: auditLogs.id, actorId: auditLogs.actorId, action: auditLogs.action, target: auditLogs.target, ip: auditLogs.ip, createdAt: auditLogs.createdAt })
        .from(auditLogs)
        .where(after ? sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)` : undefined)
        .orderBy(sql`${auditLogs.createdAt} desc, ${auditLogs.id} desc`)
        .limit(query.limit + 1)
    );
    const items = rows.slice(0, query.limit);
    return { items, nextCursor: rows.length > query.limit ? encodeCursor(items[items.length - 1]!) : null };
  });

  const aiSettings = (userId: string) =>
    db.withCtx({ role: 'super_admin', userId }, async (tx) => {
      const [s] = await tx.select().from(systemSettings).where(eq(systemSettings.id, 1));
      const today = s!.aiDay === new Date().toISOString().slice(0, 10);
      return {
        dailyBudgetUsd: s!.dailyAiBudgetUsd,
        dailyCallLimit: s!.dailyAiCallLimit,
        spentTodayUsd: today ? s!.aiSpendUsd : 0,
        callsToday: today ? s!.aiCalls : 0
      };
    });

  // Seven days of intake for the dashboard charts. Counts only, no personal data.
  app.get('/admin/stats/daily', async (request) => {
    const user = await requireSuperAdmin(deps, request);
    const { rows } = await db.withCtx(rlsContext(user), (tx) =>
      tx.execute<{ day: string; signals: number; scans: number }>(sql`
        select to_char(d, 'YYYY-MM-DD') as day,
          (select count(*)::int from signals s where s.created_at >= d and s.created_at < d + interval '1 day') as signals,
          (select count(*)::int from scans c where c.created_at >= d and c.created_at < d + interval '1 day') as scans
        from generate_series(date_trunc('day', now()) - interval '6 days', date_trunc('day', now()), interval '1 day') as d
        order by d`)
    );
    return { items: rows };
  });

  app.get('/admin/ai-settings', async (request) => aiSettings((await requireSuperAdmin(deps, request)).id));

  app.put('/admin/ai-settings', async (request) => {
    const user = await requireSuperAdmin(deps, request);
    const input = aiSettingsSchema.parse(request.body);
    await db.withCtx(rlsContext(user), async (tx) => {
      await tx.update(systemSettings).set({ dailyAiBudgetUsd: input.dailyBudgetUsd, dailyAiCallLimit: input.dailyCallLimit }).where(eq(systemSettings.id, 1));
      await audit(tx, request, user.id, 'ai.settings', undefined, input);
    });
    return aiSettings(user.id);
  });

  app.post('/admin/policies', async (request, reply) => {
    const user = await requireSuperAdmin(deps, request);
    const input = policyPublishSchema.parse(request.body);
    await db.withCtx(rlsContext(user), async (tx) => {
      if (!newer(input.version, await currentPolicyVersion(tx))) throw new HttpError(409, 'validation', { field: 'version' });
      await tx.insert(policyVersions).values(input);
      await tx.update(systemSettings).set({ currentPolicyVersion: input.version }).where(eq(systemSettings.id, 1));
      await audit(tx, request, user.id, 'policy.published', input.version);
    });
    return reply.code(201).send({ version: input.version });
  });

  // An organisation admin adds an existing, verified citizen account as a rescuer.
  app.post('/org/members', async (request, reply) => {
    const user = await requireMember(deps, request);
    if (user.role !== 'org_admin' || user.organization?.status !== 'verified') throw new HttpError(403, 'forbidden');
    deps.limit(`members:${user.id}`, 10);
    const { email } = emailOnlySchema.parse(request.body);
    await db.withCtx(SYSTEM, async (tx) => {
      const [row] = await tx
        .update(users)
        .set({ role: 'org_rescuer', orgId: user.organization!.id })
        .where(and(eq(users.emailNormalized, email), eq(users.role, 'citizen'), isNotNull(users.emailVerifiedAt)))
        .returning({ id: users.id });
      if (!row) throw new HttpError(404, 'not_found');
      await audit(tx, request, user.id, 'org.member_added', row.id, { orgId: user.organization!.id });
    });
    return reply.code(201).send({ ok: true });
  });
}
