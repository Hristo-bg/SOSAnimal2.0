import { z } from 'zod';
import { LIMITS, LOCALES, ORG_KINDS, REPORT_CONDITIONS, SIGNAL_STATUSES, type Locale, type ReportCondition, type Role, type SignalStatus } from './constants';
import { OBLAST_CODES } from './oblasts';
import { canonicalize, cleanText, isValidEik } from './text';

// Length caps abort before any further check runs, so no pattern ever sees an oversized string.
const capped = (max: number) => z.string().max(max, { abort: true });

export const emailSchema = capped(254)
  .transform((v, ctx) => canonicalize(v) ?? (ctx.addIssue({ code: 'custom', message: 'invalid_characters' }), z.NEVER))
  .pipe(z.email());

export const nameSchema = capped(80)
  .transform((v, ctx) => cleanText(v) ?? (ctx.addIssue({ code: 'custom', message: 'invalid_characters' }), z.NEVER))
  .pipe(z.string().min(2));

export const passwordSchema = capped(LIMITS.passwordMaxBytes).refine((v) => {
  const bytes = new TextEncoder().encode(v).length;
  return bytes >= LIMITS.passwordMinBytes && bytes <= LIMITS.passwordMaxBytes;
}, 'password_length');

const token = capped(100).min(20);
const note = capped(1000).trim();
const otp = capped(6).regex(/^\d{6}$/);
const phone = capped(20).regex(/^\+?[0-9 ]{6,19}$/);
const oblast = z.enum(OBLAST_CODES);

export const registerSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  displayName: nameSchema,
  locale: z.enum(LOCALES).default('bg'),
  acceptPolicies: z.literal(true),
  policyVersion: capped(10),
  organization: z
    .strictObject({
      name: nameSchema,
      eik: capped(13).refine(isValidEik, 'invalid_eik'),
      kind: z.enum(ORG_KINDS),
      oblast,
      city: capped(60).trim().min(2),
      phone
    })
    .optional()
});

export const loginSchema = z.strictObject({ email: emailSchema, password: capped(LIMITS.passwordMaxBytes), totp: otp.optional() });
export const emailOnlySchema = z.strictObject({ email: emailSchema });
export const tokenSchema = z.strictObject({ token });
export const refreshSchema = z.strictObject({ refreshToken: token });
export const acceptPolicySchema = z.strictObject({ version: capped(10) });
export const totpSchema = z.strictObject({ code: otp });
export const emptySchema = z.strictObject({});

export const createSignalSchema = z.strictObject({
  condition: z.enum(REPORT_CONDITIONS),
  species: capped(40).trim().default(''),
  description: note.default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  oblast,
  city: capped(60).trim().default(''),
  contactPhone: phone.optional(),
  scanIds: z.array(z.uuid()).min(1).max(LIMITS.maxPhotos),
  confirmDuplicate: z.boolean().default(false)
});

export const statusSchema = z.strictObject({ status: z.enum(['PENDING', 'EN_ROUTE', 'RESOLVED']), note: note.default('') });
export const logSchema = z.strictObject({ note: note.min(2) });

export const listSchema = z.strictObject({
  cursor: capped(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(SIGNAL_STATUSES).optional(),
  oblast: oblast.optional(),
  condition: z.enum(REPORT_CONDITIONS).optional(),
  mine: z.literal('true').optional()
});

export const orgReviewSchema = z.strictObject({
  decision: z.enum(['verified', 'rejected', 'suspended']),
  eikChecked: z.boolean(),
  note: note.default('')
});
export const rejectSignalSchema = z.strictObject({ reason: note.min(2) });
export const aiSettingsSchema = z.strictObject({
  dailyBudgetUsd: z.number().min(0).max(1000),
  dailyCallLimit: z.number().int().min(0).max(100_000)
});
export const policyPublishSchema = z.strictObject({
  version: capped(10).regex(/^\d{1,3}\.\d{1,3}$/),
  summaryBg: capped(4000).min(10),
  summaryEn: capped(4000).min(10)
});

export const aiResultSchema = z.strictObject({
  is_animal: z.boolean(),
  species: z.string().max(80),
  condition: z.enum(['wounded', 'dead', 'distressed', 'healthy', 'unclear']),
  urgency_score: z.number().int().min(1).max(5),
  observed_signs: z.array(z.string().max(200)).max(12),
  first_aid_bg: z.string().max(1500),
  first_aid_en: z.string().max(1500),
  confidence: z.number().min(0).max(1)
});

export type RegisterInput = z.input<typeof registerSchema>;
export type CreateSignalInput = z.input<typeof createSignalSchema>;
export type AiResult = z.infer<typeof aiResultSchema>;

export interface Me {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  locale: Locale;
  emailVerified: boolean;
  policyRequired: boolean;
  policyVersion: string;
  totpEnabled: boolean;
  organization: { id: string; name: string; status: string } | null;
}

export interface SignalSummary {
  id: string;
  status: SignalStatus;
  condition: ReportCondition;
  species: string;
  urgency: number;
  lat: number;
  lng: number;
  oblast: string;
  city: string;
  outsideBulgaria: boolean;
  createdAt: string;
  claimedByOrgId: string | null;
  claimedByOrgName: string | null;
  thumbId: string | null;
}

export interface SignalDetail extends SignalSummary {
  description: string;
  contactPhone: string | null;
  ai: AiResult | null;
  photoIds: string[];
  logs: { id: string; note: string; status: string | null; createdAt: string }[];
}
