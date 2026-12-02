import { sql } from 'drizzle-orm';
import { boolean, customType, date, doublePrecision, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { ORG_KINDS, REPORT_CONDITIONS, ROLES, SIGNAL_STATUSES, type AiResult } from '@sos/shared';

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (v) => Buffer.from(v)
});
const id = () => uuid('id').primaryKey().default(sql`gen_random_uuid()`);
// Millisecond precision so a JavaScript Date round-trips exactly through pagination cursors.
const ts = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const createdAt = () => ts('created_at').notNull().defaultNow();

export const userRole = pgEnum('user_role', ROLES);
export const signalStatus = pgEnum('signal_status', SIGNAL_STATUSES);
export const reportCondition = pgEnum('report_condition', REPORT_CONDITIONS);
export const orgKind = pgEnum('org_kind', ORG_KINDS);
export const orgStatus = pgEnum('org_status', ['pending', 'verified', 'rejected', 'suspended']);

export const organizations = pgTable('organizations', {
  id: id(),
  name: text('name').notNull(),
  nameNormalized: text('name_normalized').notNull().unique(),
  eik: text('eik').notNull().unique(),
  kind: orgKind('kind').notNull(),
  oblast: text('oblast').notNull(),
  city: text('city').notNull(),
  phone: text('phone').notNull(),
  status: orgStatus('status').notNull().default('pending'),
  reviewNote: text('review_note'),
  reviewedBy: uuid('reviewed_by'),
  reviewedAt: ts('reviewed_at'),
  createdAt: createdAt()
});

export const users = pgTable(
  'users',
  {
    id: id(),
    emailNormalized: text('email_normalized').notNull(),
    displayName: text('display_name').notNull(),
    displayNameNormalized: text('display_name_normalized').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: userRole('role').notNull().default('citizen'),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    locale: text('locale').notNull().default('bg'),
    emailVerifiedAt: ts('email_verified_at'),
    acceptedPolicyVersion: text('accepted_policy_version'),
    acceptedAt: ts('accepted_at'),
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabled: boolean('totp_enabled').notNull().default(false),
    lastUsedTotpStep: integer('last_used_totp_step'),
    totpFailures: integer('totp_failures').notNull().default(0),
    totpLockedUntil: ts('totp_locked_until'),
    createdAt: createdAt()
  },
  (t) => [uniqueIndex('users_email_normalized_uq').on(t.emailNormalized), uniqueIndex('users_display_name_uq').on(t.displayNameNormalized)]
);

const userRef = () => uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

export const emailTokens = pgTable('email_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  userId: userRef(),
  expiresAt: ts('expires_at').notNull(),
  consumedAt: ts('consumed_at')
});

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: userRef(),
    familyId: uuid('family_id').notNull(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at')
  },
  (t) => [index('refresh_family_idx').on(t.familyId)]
);

export const wsTickets = pgTable('ws_tickets', {
  tokenHash: text('token_hash').primaryKey(),
  userId: userRef(),
  expiresAt: ts('expires_at').notNull(),
  consumedAt: ts('consumed_at')
});

// Account linking for a future OAuth provider. Identity is (provider, tenant, subject), never the email.
export const oauthIdentities = pgTable(
  'oauth_identities',
  {
    provider: text('provider').notNull(),
    tenantId: text('tenant_id').notNull().default(''),
    subject: text('subject').notNull(),
    userId: userRef(),
    createdAt: createdAt()
  },
  (t) => [primaryKey({ columns: [t.provider, t.tenantId, t.subject] })]
);

export const signals = pgTable(
  'signals',
  {
    id: id(),
    reporterId: uuid('reporter_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    status: signalStatus('status').notNull().default('PENDING'),
    condition: reportCondition('condition').notNull(),
    species: text('species').notNull().default(''),
    description: text('description').notNull().default(''),
    urgency: integer('urgency').notNull(),
    ai: jsonb('ai').$type<AiResult>(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    oblast: text('oblast').notNull(),
    city: text('city').notNull().default(''),
    contactPhone: text('contact_phone'),
    outsideBulgaria: boolean('outside_bulgaria').notNull().default(false),
    claimedByOrgId: uuid('claimed_by_org_id').references(() => organizations.id),
    claimedAt: ts('claimed_at'),
    resolvedAt: ts('resolved_at'),
    createdAt: createdAt()
  },
  (t) => [
    index('signals_status_oblast_created_idx').on(t.status, t.oblast, t.createdAt.desc()),
    index('signals_created_idx').on(t.createdAt.desc(), t.id.desc()),
    index('signals_lat_lng_idx').on(t.lat, t.lng),
    index('signals_reporter_idx').on(t.reporterId),
    index('signals_claimed_org_idx').on(t.claimedByOrgId)
  ]
);

// A processed photo. It is attached to a signal when the reporter submits.
export const scans = pgTable(
  'scans',
  {
    id: id(),
    userId: userRef(),
    signalId: uuid('signal_id').references(() => signals.id, { onDelete: 'cascade' }),
    result: jsonb('result').$type<AiResult>(),
    // shortcut: photos live in Postgres; move to object storage when the database size or egress matters.
    image: bytea('image'),
    createdAt: createdAt()
  },
  (t) => [index('scans_user_created_idx').on(t.userId, t.createdAt), index('scans_signal_idx').on(t.signalId)]
);

export const rescueLogs = pgTable(
  'rescue_logs',
  {
    id: id(),
    signalId: uuid('signal_id').notNull().references(() => signals.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id').references(() => organizations.id),
    userId: userRef(),
    status: signalStatus('status'),
    note: text('note').notNull().default(''),
    createdAt: createdAt()
  },
  (t) => [index('rescue_logs_signal_idx').on(t.signalId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    target: text('target'),
    ip: text('ip'),
    meta: jsonb('meta'),
    createdAt: createdAt()
  },
  (t) => [index('audit_created_idx').on(t.createdAt.desc(), t.id.desc())]
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    userId: userRef(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    response: jsonb('response'),
    createdAt: createdAt()
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })]
);

// Scaffold for NGO donations: a payment webhook inserts here first and ignores conflicts.
export const processedWebhookEvents = pgTable(
  'processed_webhook_events',
  { provider: text('provider').notNull(), eventId: text('event_id').notNull(), processedAt: ts('processed_at').notNull().defaultNow() },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })]
);

export const systemSettings = pgTable('system_settings', {
  id: integer('id').primaryKey(),
  dailyAiBudgetUsd: numeric('daily_ai_budget_usd', { precision: 10, scale: 4, mode: 'number' }).notNull().default(5),
  dailyAiCallLimit: integer('daily_ai_call_limit').notNull().default(500),
  aiDay: date('ai_day'),
  aiCalls: integer('ai_calls').notNull().default(0),
  aiSpendUsd: numeric('ai_spend_usd', { precision: 10, scale: 4, mode: 'number' }).notNull().default(0),
  currentPolicyVersion: text('current_policy_version').notNull()
});

export const policyVersions = pgTable('policy_versions', {
  version: text('version').primaryKey(),
  summaryBg: text('summary_bg').notNull(),
  summaryEn: text('summary_en').notNull(),
  publishedAt: ts('published_at').notNull().defaultNow()
});

export const oblasts = pgTable('oblasts', { code: text('code').primaryKey(), nameBg: text('name_bg').notNull(), nameEn: text('name_en').notNull() });

export const municipalities = pgTable(
  'municipalities',
  { oblastCode: text('oblast_code').notNull().references(() => oblasts.code), nameBg: text('name_bg').notNull(), nameEn: text('name_en').notNull() },
  (t) => [primaryKey({ columns: [t.oblastCode, t.nameEn] })]
);
