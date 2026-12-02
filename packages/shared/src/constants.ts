export const CURRENT_POLICY_VERSION = '1.0';

export const ROLES = ['citizen', 'org_rescuer', 'org_admin', 'super_admin'] as const;
export const SIGNAL_STATUSES = ['PENDING', 'CLAIMED', 'EN_ROUTE', 'RESOLVED', 'REJECTED'] as const;
export const REPORT_CONDITIONS = ['wounded', 'dead', 'distressed'] as const;
export const ORG_KINDS = ['ngo', 'municipal_shelter', 'vet_clinic'] as const;
export const LOCALES = ['bg', 'en'] as const;

export type Role = (typeof ROLES)[number];
export type SignalStatus = (typeof SIGNAL_STATUSES)[number];
export type ReportCondition = (typeof REPORT_CONDITIONS)[number];
export type OrgKind = (typeof ORG_KINDS)[number];
export type Locale = (typeof LOCALES)[number];

export const LIMITS = Object.freeze({
  maxPhotos: 3,
  maxUploadBytes: 5 * 1024 * 1024,
  jsonBodyBytes: 64 * 1024,
  passwordMinBytes: 12,
  passwordMaxBytes: 128,
  dailySignalsPerUser: 10,
  dailyScansPerUser: 20,
  duplicateRadiusMeters: 150,
  duplicateWindowMinutes: 30,
  requestTimeoutMs: 10_000,
  scanTimeoutMs: 25_000
});

export const BG_BOUNDS = Object.freeze({ latMin: 41.2, latMax: 44.2, lngMin: 22.3, lngMax: 28.6 });

export const isInBulgaria = (lat: number, lng: number) =>
  lat >= BG_BOUNDS.latMin && lat <= BG_BOUNDS.latMax && lng >= BG_BOUNDS.lngMin && lng <= BG_BOUNDS.lngMax;
