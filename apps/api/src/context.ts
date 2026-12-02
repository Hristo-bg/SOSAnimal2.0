import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Role } from '@sos/shared';
import type { Config } from './config';
import { verifyAccessToken } from './crypto';
import { SYSTEM, type Ctx, type Db, type Tx } from './db';
import { auditLogs, organizations, systemSettings, users } from './db/schema';
import type { Mailer } from './email';
import { HttpError, createLimiter } from './http';
import type { Hub } from './realtime';
import type { Scanner } from './scanner';

export interface Deps {
  config: Config;
  db: Db;
  mailer: Mailer;
  scanner: Scanner;
  hub: Hub;
  limit: ReturnType<typeof createLimiter>;
}

export interface Principal {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  locale: 'bg' | 'en';
  emailVerified: boolean;
  policyRequired: boolean;
  policyVersion: string;
  totpEnabled: boolean;
  organization: { id: string; name: string; status: string } | null;
}

export const currentPolicyVersion = async (tx: Tx) =>
  (await tx.select({ v: systemSettings.currentPolicyVersion }).from(systemSettings).where(eq(systemSettings.id, 1)))[0]!.v;

/** Role, org status and policy state are read on every request, so revocation is immediate. */
export async function loadPrincipal(db: Db, userId: string): Promise<Principal | null> {
  return db.withCtx(SYSTEM, async (tx) => {
    const [row] = await tx
      .select({
        id: users.id,
        email: users.emailNormalized,
        displayName: users.displayName,
        role: users.role,
        locale: users.locale,
        verifiedAt: users.emailVerifiedAt,
        accepted: users.acceptedPolicyVersion,
        totpEnabled: users.totpEnabled,
        orgId: organizations.id,
        orgName: organizations.name,
        orgStatus: organizations.status
      })
      .from(users)
      .leftJoin(organizations, eq(users.orgId, organizations.id))
      .where(eq(users.id, userId));
    if (!row) return null;
    const version = await currentPolicyVersion(tx);
    return {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      locale: row.locale === 'en' ? 'en' : 'bg',
      emailVerified: row.verifiedAt !== null,
      policyRequired: row.accepted !== version,
      policyVersion: version,
      totpEnabled: row.totpEnabled,
      organization: row.orgId ? { id: row.orgId, name: row.orgName!, status: row.orgStatus! } : null
    };
  });
}

export async function authenticate({ config, db, limit }: Deps, request: FastifyRequest): Promise<Principal> {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ') || header.length > 1000) throw new HttpError(401, 'unauthorized');
  const userId = await verifyAccessToken(header.slice(7), config.jwtSecret).catch(() => {
    throw new HttpError(401, 'unauthorized');
  });
  limit(`user:${userId}`, config.rateLimits.global);
  const principal = await loadPrincipal(db, userId);
  if (!principal) throw new HttpError(401, 'unauthorized');
  return principal;
}

/** Full access needs a verified email and the current rules accepted. */
export async function requireMember(deps: Deps, request: FastifyRequest): Promise<Principal> {
  const user = await authenticate(deps, request);
  if (!user.emailVerified) throw new HttpError(403, 'email_unverified');
  if (user.policyRequired) throw new HttpError(403, 'policy_required');
  return user;
}

export async function requireSuperAdmin(deps: Deps, request: FastifyRequest): Promise<Principal> {
  const user = await requireMember(deps, request);
  if (user.role !== 'super_admin') throw new HttpError(403, 'forbidden');
  return user;
}

export const isOrgMember = (user: Principal) => (user.role === 'org_admin' || user.role === 'org_rescuer') && user.organization !== null;

export async function requireVerifiedOrg(deps: Deps, request: FastifyRequest): Promise<Principal & { organization: { id: string; name: string } }> {
  const user = await requireMember(deps, request);
  if (!isOrgMember(user)) throw new HttpError(403, 'forbidden');
  if (user.organization!.status !== 'verified') throw new HttpError(403, 'org_not_verified');
  return user as Principal & { organization: { id: string; name: string } };
}

export function rlsContext(user: Principal): Ctx {
  if (user.role === 'super_admin') return { role: 'super_admin', userId: user.id };
  if (isOrgMember(user) && user.organization!.status === 'verified') return { role: 'org', userId: user.id, orgId: user.organization!.id };
  return { role: 'citizen', userId: user.id };
}

export async function audit(tx: Tx, request: FastifyRequest | null, actorId: string, action: string, target?: string, meta?: Record<string, unknown>) {
  // request.ip honours the configured proxy hop count; the raw header is never read.
  await tx.insert(auditLogs).values({ actorId, action, target, ip: request?.ip, meta });
}
