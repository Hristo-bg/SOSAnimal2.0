import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { LIMITS, createSignalSchema, emptySchema, isInBulgaria, listSchema, logSchema, statusSchema, type SignalStatus } from '@sos/shared';
import { audit, requireMember, requireVerifiedOrg, rlsContext, type Deps, type Principal } from '../context';
import { sha256 } from '../crypto';
import { SYSTEM, setCtx, type Tx } from '../db';
import { rescueLogs, scans, signals, systemSettings } from '../db/schema';
import { HttpError, decodeCursor, encodeCursor, uuidParam } from '../http';
import { detectImageType } from '../scanner';

interface QueueRow extends Record<string, unknown> {
  id: string;
  status: SignalStatus;
  condition: string;
  species: string;
  urgency: number;
  lat: number;
  lng: number;
  oblast: string;
  city: string;
  outsideBulgaria: boolean;
  claimedByOrgId: string | null;
  claimedByOrgName: string | null;
  thumbId: string | null;
  createdAt: Date | string;
}

const queueColumns = sql`id, status, condition, species, urgency, lat, lng, oblast, city, outside_bulgaria as "outsideBulgaria",
  claimed_by_org_id as "claimedByOrgId", claimed_by_org_name as "claimedByOrgName", created_at as "createdAt",
  (select s.id from scans s where s.signal_id = v_signal_queue.id order by s.created_at limit 1) as "thumbId"`;

const toSummary = (row: QueueRow) => ({ ...row, createdAt: new Date(row.createdAt) });

// Serialises the check-then-insert paths (daily limits, duplicate detection) for one key.
const lock = (tx: Tx, key: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);

export function signalRoutes(app: FastifyInstance, deps: Deps) {
  const { config, db, hub, limit, scanner } = deps;
  const throttle = (request: FastifyRequest, user: Principal, bucket: 'scan' | 'signals') => {
    limit(`${bucket}:ip:${request.ip}`, config.rateLimits[bucket]);
    limit(`${bucket}:user:${user.id}`, config.rateLimits[bucket]);
  };

  /** Global daily circuit breaker, reserved atomically before the paid call. */
  async function reserveBudget() {
    const cost = config.scanner.costPerScanUsd;
    const sameDay = sql`${systemSettings.aiDay} = current_date`;
    const calls = sql`(case when ${sameDay} then ${systemSettings.aiCalls} else 0 end)`;
    const spend = sql`(case when ${sameDay} then ${systemSettings.aiSpendUsd} else 0 end)`;
    const rows = await db.withCtx(SYSTEM, (tx) =>
      tx
        .update(systemSettings)
        .set({ aiDay: sql`current_date`, aiCalls: sql`${calls} + 1`, aiSpendUsd: sql`${spend} + ${cost}::numeric` })
        .where(and(eq(systemSettings.id, 1), sql`${calls} < ${systemSettings.dailyAiCallLimit}`, sql`${spend} + ${cost}::numeric <= ${systemSettings.dailyAiBudgetUsd}`))
        .returning({ id: systemSettings.id })
    );
    if (!rows.length) throw new HttpError(429, 'budget_exceeded');
  }

  app.post('/ai/scan', async (request) => {
    const user = await requireMember(deps, request);
    throttle(request, user, 'scan');
    if (!request.isMultipart()) throw new HttpError(415, 'invalid_image');
    const part = await request.file();
    if (!part) throw new HttpError(400, 'validation');
    const upload = await part.toBuffer();
    const mime = detectImageType(upload);
    if (!mime) throw new HttpError(415, 'invalid_image');

    const scanId = await db.withCtx(rlsContext(user), async (tx) => {
      await lock(tx, `scan:${user.id}`);
      const { rows } = await tx.execute<{ n: number }>(
        sql`select count(*)::int as n from scans where user_id = ${user.id} and created_at > now() - interval '24 hours'`
      );
      if (rows[0]!.n >= LIMITS.dailyScansPerUser) throw new HttpError(429, 'daily_limit');
      const [row] = await tx.insert(scans).values({ userId: user.id }).returning({ id: scans.id });
      return row!.id;
    });

    // A failure that cost nothing must not use up the user's daily scans, or an outage would lock reporters out.
    const forget = () => db.withCtx(SYSTEM, (tx) => tx.delete(scans).where(eq(scans.id, scanId)));
    await reserveBudget().catch(async (error) => {
      await forget();
      throw error;
    });
    const { result, image } = await scanner(upload, mime).catch(async (error: { unbilled?: boolean }) => {
      if (error.unbilled) {
        await forget();
        await db.withCtx(SYSTEM, (tx) =>
          tx.execute(sql`update system_settings set ai_calls = greatest(ai_calls - 1, 0),
            ai_spend_usd = greatest(ai_spend_usd - ${config.scanner.costPerScanUsd}::numeric, 0) where id = 1 and ai_day = current_date`)
        );
      }
      throw error;
    });
    await db.withCtx(rlsContext(user), (tx) => tx.update(scans).set({ result, image }).where(eq(scans.id, scanId)));
    return { scanId, result };
  });

  app.post('/signals', async (request, reply) => {
    const user = await requireMember(deps, request);
    throttle(request, user, 'signals');
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || key.length < 8 || key.length > 80) throw new HttpError(400, 'validation', { field: 'idempotency-key' });
    const input = createSignalSchema.parse(request.body);
    const requestHash = sha256(JSON.stringify(input));
    const ctx = rlsContext(user);

    // Key, checks and insert share one transaction: a concurrent retry waits on the key, a failure frees it.
    const outcome = await db.withCtx(ctx, async (tx) => {
      const claimed = await tx.execute(
        sql`insert into idempotency_keys (user_id, key, request_hash) values (${user.id}, ${key}, ${requestHash}) on conflict do nothing returning key`
      );
      if (!claimed.rows.length) {
        const { rows } = await tx.execute<{ request_hash: string; response: { id: string; status: string } }>(
          sql`select request_hash, response from idempotency_keys where user_id = ${user.id} and key = ${key}`
        );
        if (rows[0]?.request_hash !== requestHash) throw new HttpError(422, 'idempotency_conflict');
        return { body: rows[0].response, fresh: false };
      }

      await lock(tx, 'signal-create');
      const daily = await tx.execute<{ n: number }>(
        sql`select count(*)::int as n from signals where reporter_id = ${user.id} and created_at > now() - interval '24 hours'`
      );
      if (daily.rows[0]!.n >= LIMITS.dailySignalsPerUser) throw new HttpError(429, 'daily_limit');

      if (!input.confirmDuplicate) {
        const latDelta = LIMITS.duplicateRadiusMeters / 111_320;
        const lngDelta = latDelta / Math.max(Math.cos((input.lat * Math.PI) / 180), 0.01);
        await setCtx(tx, SYSTEM); // other people's signals are invisible to the reporter
        const near = await tx.execute(sql`select 1 from signals
          where lat between ${input.lat - latDelta} and ${input.lat + latDelta}
            and lng between ${input.lng - lngDelta} and ${input.lng + lngDelta}
            and status in ('PENDING', 'CLAIMED', 'EN_ROUTE')
            and created_at > now() - make_interval(mins => ${LIMITS.duplicateWindowMinutes})
          limit 1`);
        await setCtx(tx, ctx);
        if (near.rows.length) throw new HttpError(409, 'duplicate_signal');
      }

      const photos = await tx
        .select({ id: scans.id, result: scans.result })
        .from(scans)
        .where(and(inArray(scans.id, input.scanIds), eq(scans.userId, user.id), isNull(scans.signalId), sql`${scans.result} is not null`))
        .for('update');
      if (photos.length !== input.scanIds.length) throw new HttpError(400, 'validation', { field: 'scanIds' });
      const animals = photos.flatMap((p) => (p.result!.is_animal ? [p.result!] : []));
      if (!animals.length) throw new HttpError(422, 'not_animal');
      const ai = animals.reduce((a, b) => (b.urgency_score > a.urgency_score ? b : a));

      const { scanIds, confirmDuplicate: _confirm, species, ...fields } = input;
      const [signal] = await tx
        .insert(signals)
        .values({ ...fields, species: species || ai.species, reporterId: user.id, urgency: ai.urgency_score, ai, outsideBulgaria: !isInBulgaria(input.lat, input.lng) })
        .returning({ id: signals.id, status: signals.status, outsideBulgaria: signals.outsideBulgaria });
      await tx.update(scans).set({ signalId: signal!.id }).where(inArray(scans.id, scanIds));
      await tx.execute(sql`update idempotency_keys set response = ${JSON.stringify(signal)}::jsonb where user_id = ${user.id} and key = ${key}`);
      await audit(tx, request, user.id, 'signal.created', signal!.id);
      return { body: signal!, fresh: true };
    });

    if (outcome.fresh) hub.signalChanged({ id: outcome.body.id, status: 'PENDING', reporterId: user.id, created: true });
    return reply.code(201).send(outcome.body);
  });

  app.get('/signals', async (request) => {
    const user = await requireMember(deps, request);
    const query = listSchema.parse(request.query);
    const filters = [sql`true`];
    if (query.status) filters.push(sql`status = ${query.status}`);
    if (query.oblast) filters.push(sql`oblast = ${query.oblast}`);
    if (query.condition) filters.push(sql`condition = ${query.condition}`);
    if (query.mine) filters.push(sql`reporter_id = ${user.id}`);
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      filters.push(sql`(created_at, id) < (${c.createdAt}::timestamptz, ${c.id}::uuid)`);
    }
    const { rows } = await db.withCtx(rlsContext(user), (tx) =>
      tx.execute<QueueRow>(
        sql`select ${queueColumns} from v_signal_queue where ${sql.join(filters, sql` and `)} order by created_at desc, id desc limit ${query.limit + 1}`
      )
    );
    const items = rows.slice(0, query.limit).map(toSummary);
    return { items, nextCursor: rows.length > query.limit ? encodeCursor(items[items.length - 1]!) : null };
  });

  app.get<{ Params: { id: string } }>('/signals/:id', async (request) => {
    const user = await requireMember(deps, request);
    const id = uuidParam(request.params.id);
    return db.withCtx(rlsContext(user), async (tx) => {
      const { rows } = await tx.execute<QueueRow>(sql`select ${queueColumns} from v_signal_queue where id = ${id}`);
      if (!rows[0]) throw new HttpError(404, 'not_found');
      const [extra] = await tx
        .select({ description: signals.description, contactPhone: signals.contactPhone, ai: signals.ai, reporterId: signals.reporterId })
        .from(signals)
        .where(eq(signals.id, id));
      const photos = await tx.select({ id: scans.id }).from(scans).where(eq(scans.signalId, id)).orderBy(scans.createdAt);
      const logs = await tx
        .select({ id: rescueLogs.id, note: rescueLogs.note, status: rescueLogs.status, createdAt: rescueLogs.createdAt })
        .from(rescueLogs)
        .where(eq(rescueLogs.signalId, id))
        .orderBy(desc(rescueLogs.createdAt))
        .limit(100);
      const { reporterId, contactPhone, ...detail } = extra!;
      // The phone number is shown only to the reporter, the claiming organisation and administrators.
      const mayCall = reporterId === user.id || user.role === 'super_admin' || (rows[0].claimedByOrgId !== null && rows[0].claimedByOrgId === user.organization?.id);
      return { ...toSummary(rows[0]), ...detail, contactPhone: mayCall ? contactPhone : null, photoIds: photos.map((p) => p.id), logs };
    });
  });

  app.get<{ Params: { id: string; photoId: string } }>('/signals/:id/photos/:photoId', async (request, reply) => {
    const user = await requireMember(deps, request);
    const id = uuidParam(request.params.id);
    const photoId = uuidParam(request.params.photoId);
    const [photo] = await db.withCtx(rlsContext(user), (tx) =>
      tx.select({ image: scans.image }).from(scans).where(and(eq(scans.id, photoId), eq(scans.signalId, id)))
    );
    if (!photo?.image) throw new HttpError(404, 'not_found');
    return reply.type('image/webp').send(photo.image);
  });

  app.post<{ Params: { id: string } }>('/signals/:id/claim', async (request) => {
    const user = await requireVerifiedOrg(deps, request);
    throttle(request, user, 'signals');
    emptySchema.parse(request.body ?? {});
    const id = uuidParam(request.params.id);
    const orgId = user.organization.id;

    const row = await db.withCtx(rlsContext(user), async (tx) => {
      // The whole race is decided here: only one UPDATE can see status = 'PENDING'.
      const [claimed] = await tx
        .update(signals)
        .set({ status: 'CLAIMED', claimedByOrgId: orgId, claimedAt: new Date() })
        .where(and(eq(signals.id, id), eq(signals.status, 'PENDING')))
        .returning({ reporterId: signals.reporterId });
      if (!claimed) return null;
      await tx.insert(rescueLogs).values({ signalId: id, orgId, userId: user.id, status: 'CLAIMED' });
      await audit(tx, request, user.id, 'signal.claimed', id, { orgId });
      return claimed;
    });

    if (!row) {
      const exists = await db.withCtx(SYSTEM, (tx) => tx.select({ id: signals.id }).from(signals).where(eq(signals.id, id)));
      throw exists.length ? new HttpError(409, 'already_claimed') : new HttpError(404, 'not_found');
    }
    hub.signalChanged({ id, status: 'CLAIMED', reporterId: row.reporterId });
    return { id, status: 'CLAIMED' };
  });

  const FROM: Record<'PENDING' | 'EN_ROUTE' | 'RESOLVED', SignalStatus[]> = {
    EN_ROUTE: ['CLAIMED'],
    RESOLVED: ['CLAIMED', 'EN_ROUTE'],
    PENDING: ['CLAIMED', 'EN_ROUTE'] // release back to the queue
  };

  app.post<{ Params: { id: string } }>('/signals/:id/status', async (request) => {
    const user = await requireVerifiedOrg(deps, request);
    throttle(request, user, 'signals');
    const { status, note } = statusSchema.parse(request.body);
    const id = uuidParam(request.params.id);
    const orgId = user.organization.id;

    const reporterId = await db.withCtx(rlsContext(user), async (tx) => {
      const [current] = await tx
        .select({ reporterId: signals.reporterId, status: signals.status })
        .from(signals)
        .where(and(eq(signals.id, id), eq(signals.claimedByOrgId, orgId)))
        .for('update');
      if (!current) throw new HttpError(404, 'not_found');
      if (!FROM[status].includes(current.status)) throw new HttpError(409, 'validation');
      // Logged before the update: after a release the organisation no longer owns the case.
      await tx.insert(rescueLogs).values({ signalId: id, orgId, userId: user.id, status, note });
      await tx
        .update(signals)
        .set({
          status,
          resolvedAt: status === 'RESOLVED' ? new Date() : null,
          ...(status === 'PENDING' ? { claimedByOrgId: null, claimedAt: null } : {})
        })
        .where(eq(signals.id, id));
      await audit(tx, request, user.id, 'signal.status', id, { status });
      return current.reporterId;
    });

    hub.signalChanged({ id, status, reporterId });
    return { id, status };
  });

  app.post<{ Params: { id: string } }>('/signals/:id/logs', async (request, reply) => {
    const user = await requireVerifiedOrg(deps, request);
    throttle(request, user, 'signals');
    const { note } = logSchema.parse(request.body);
    const id = uuidParam(request.params.id);
    await db.withCtx(rlsContext(user), async (tx) => {
      const [own] = await tx.select({ id: signals.id }).from(signals).where(and(eq(signals.id, id), eq(signals.claimedByOrgId, user.organization.id)));
      if (!own) throw new HttpError(404, 'not_found');
      await tx.insert(rescueLogs).values({ signalId: id, orgId: user.organization.id, userId: user.id, note });
    });
    return reply.code(201).send({ ok: true });
  });
}
