// No OAuth routes exist yet. These are the only two ways a future provider may touch accounts.
import { and, eq } from 'drizzle-orm';
import type { Tx } from './db';
import { oauthIdentities } from './db/schema';
import { HttpError } from './http';

export interface OAuthClaims {
  provider: string;
  tenantId?: string; // `tid` for multi-tenant issuers
  subject: string; // immutable `oid` or `sub`
  email?: string;
  email_verified?: unknown;
}

const assertVerified = (claims: OAuthClaims) => {
  if (claims.email_verified !== true || !claims.subject) throw new HttpError(401, 'unauthorized');
};

/** Finds the linked account by immutable identity. The email is never used to match. */
export async function findOAuthUser(tx: Tx, claims: OAuthClaims): Promise<string | null> {
  assertVerified(claims);
  const [row] = await tx
    .select({ userId: oauthIdentities.userId })
    .from(oauthIdentities)
    .where(and(eq(oauthIdentities.provider, claims.provider), eq(oauthIdentities.tenantId, claims.tenantId ?? ''), eq(oauthIdentities.subject, claims.subject)));
  return row?.userId ?? null;
}

/** `userId` must come from an already authenticated session, never from the claims. */
export async function linkOAuthIdentity(tx: Tx, userId: string, claims: OAuthClaims) {
  assertVerified(claims);
  await tx.insert(oauthIdentities).values({ userId, provider: claims.provider, tenantId: claims.tenantId ?? '', subject: claims.subject });
}
