// Idempotent administrator bootstrap: `pnpm seed:admin`. Demo data is added in local development only.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import { canonicalize, passwordSchema, type AiResult } from '@sos/shared';
import { currentPolicyVersion } from '../context';
import { hashPassword } from '../crypto';
import { SYSTEM, openDb, type Db, type Tx } from './index';
import { auditLogs, organizations, scans, signals, users } from './schema';

export const ADMIN_EMAIL = 'admin@sos-animal.bg';
const ADMIN_NAME = 'SOS Animal Admin';
const DEV_PASSWORD = 'SosAdmin!2026#BG';

type Env = Record<string, string | undefined>;

/** Local means a development NODE_ENV *and* a database on this machine, so a Neon URL never gets the known password. */
export function isLocal(env: Env): boolean {
  if (!['', 'development', 'test'].includes(env.NODE_ENV ?? '')) return false;
  const url = env.DATABASE_URL || 'pglite://./.data/pg';
  if (url.startsWith('pglite://')) return true;
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function adminPassword(env: Env): string {
  const given = env.SEED_ADMIN_PASSWORD;
  if (!given && !isLocal(env)) throw new Error('SEED_ADMIN_PASSWORD is required outside local development. There is no default password there.');
  const password = given || DEV_PASSWORD;
  if (!isLocal(env) && password === DEV_PASSWORD) throw new Error('SEED_ADMIN_PASSWORD must not be the public development password.');
  if (!passwordSchema.safeParse(password).success) throw new Error('SEED_ADMIN_PASSWORD must be 12 to 128 bytes.');
  return password;
}

export async function seedAdmin(db: Db, env: Env) {
  const local = isLocal(env);
  const password = adminPassword(env);
  const passwordHash = await hashPassword(password); // Argon2id
  const email = canonicalize(ADMIN_EMAIL)!;

  const outcome = await db.withCtx(SYSTEM, async (tx) => {
    const policy = await currentPolicyVersion(tx);
    const [existing] = await tx.select({ id: users.id, role: users.role }).from(users).where(eq(users.emailNormalized, email));
    // Anyone can register an address. Promoting such an account would hand them the administrator role.
    if (existing && existing.role !== 'super_admin' && !local) {
      throw new Error(`${ADMIN_EMAIL} already belongs to an ordinary account. Review and remove it before seeding.`);
    }
    // Outside local development nobody has read the rules yet, so none are recorded as accepted.
    const accepted = local ? { acceptedPolicyVersion: policy, acceptedAt: new Date() } : {};
    let result: 'created' | 'updated' | 'unchanged';
    let id = existing?.id;
    if (!existing) {
      const [row] = await tx
        .insert(users)
        .values({ emailNormalized: email, displayName: ADMIN_NAME, displayNameNormalized: canonicalize(ADMIN_NAME)!, passwordHash, role: 'super_admin', emailVerifiedAt: new Date(), ...accepted })
        .returning({ id: users.id });
      id = row!.id;
      result = 'created';
    } else if (local) {
      // Re-running restores the development sign-in, including switching 2FA back off.
      await tx
        .update(users)
        .set({ passwordHash, role: 'super_admin', orgId: null, emailVerifiedAt: new Date(), totpEnabled: false, totpSecretEnc: null, totpFailures: 0, totpLockedUntil: null, ...accepted })
        .where(eq(users.id, existing.id));
      result = 'updated';
    } else {
      result = 'unchanged'; // never overwrite a production password
    }
    if (result !== 'unchanged') await tx.insert(auditLogs).values({ actorId: id!, action: 'admin.seeded', target: id! });
    if (local) await seedDemo(tx, policy);
    return result;
  });

  return { outcome, local, password };
}

const demoAi = (species: string, condition: AiResult['condition'], urgency: number, sign: string): AiResult => ({
  is_animal: true,
  species,
  condition,
  urgency_score: urgency,
  observed_signs: [sign],
  first_aid_bg: 'Пазете дистанция, не местете животното и изчакайте спасителен екип. При опасност звъннете на 112.',
  first_aid_en: 'Keep your distance, do not move the animal and wait for a rescue team. If in danger call 112.',
  confidence: 0.5
});

const DEMO = {
  dog: '7c1f4a2e-5b9d-4e63-a1c8-2f0d9b6e41a7',
  stork: 'b4e29d15-8a3c-47f1-9d62-5c7a0e1f83b4',
  hedgehog: '2a9d6c80-f13b-4d5e-8b47-e91c3a7f50d2'
};

/** Fixed ids make this safe to repeat. Everything is labelled as demo data. */
async function seedDemo(tx: Tx, policy: string) {
  const orgId = '00000000-0000-4000-8000-0000000000a1';
  const reporterId = '00000000-0000-4000-8000-0000000000b1';
  await tx
    .insert(organizations)
    .values({
      id: orgId,
      name: 'Sofia Animal Rescue Demo NGO',
      nameNormalized: 'sofia animal rescue demo ngo',
      eik: '200000002',
      kind: 'ngo',
      oblast: 'BG-22',
      city: 'София',
      phone: '+359 888 000 000',
      status: 'verified',
      reviewNote: 'Demo data (local development only)',
      reviewedAt: new Date()
    })
    .onConflictDoNothing();
  await tx
    .insert(users)
    .values({
      id: reporterId,
      emailNormalized: 'demo.reporter@example.org',
      displayName: 'Demo Reporter',
      displayNameNormalized: 'demo reporter',
      passwordHash: await hashPassword(randomBytes(32).toString('base64url')), // nobody can sign in
      emailVerifiedAt: new Date(),
      acceptedPolicyVersion: policy
    })
    .onConflictDoNothing();
  await tx
    .insert(signals)
    .values([
      {
        id: DEMO.dog,
        reporterId,
        condition: 'wounded',
        species: 'куче',
        description: 'Демо сигнал: куче край алея в Южен парк не стъпва на задния ляв крак.',
        urgency: 4,
        ai: demoAi('куче', 'wounded', 4, 'Не стъпва на задния ляв крак'),
        lat: 42.6708,
        lng: 23.3093,
        oblast: 'BG-22',
        city: 'София'
      },
      {
        id: DEMO.stork,
        reporterId,
        condition: 'distressed',
        species: 'щъркел',
        description: 'Демо сигнал: щъркел, оплетен във въже край река Марица.',
        urgency: 3,
        ai: demoAi('щъркел', 'distressed', 3, 'Въже около едното крило'),
        lat: 42.1478,
        lng: 24.7489,
        oblast: 'BG-16',
        city: 'Пловдив'
      },
      {
        id: DEMO.hedgehog,
        reporterId,
        condition: 'distressed',
        species: 'таралеж',
        description: 'Демо сигнал: таралеж край оживена улица, не се свива и не се отдръпва.',
        urgency: 3,
        ai: demoAi('таралеж', 'distressed', 3, 'Неподвижен близо до платното'),
        lat: 43.2141,
        lng: 27.9147,
        oblast: 'BG-03',
        city: 'Варна'
      }
    ])
    .onConflictDoNothing();

  // Openly licensed sample photos (see assets/demo-photos/CREDITS.md), attached like a processed scan.
  const photo = (name: string) => readFileSync(new URL(`../../assets/demo-photos/${name}.webp`, import.meta.url));
  await tx
    .insert(scans)
    .values(
      (
        [
          ['d1', DEMO.dog, 'dog', demoAi('куче', 'wounded', 4, 'Не стъпва на задния ляв крак')],
          ['d2', DEMO.stork, 'stork', demoAi('щъркел', 'distressed', 3, 'Въже около едното крило')],
          ['d3', DEMO.hedgehog, 'hedgehog', demoAi('таралеж', 'distressed', 3, 'Неподвижен близо до платното')]
        ] as const
      ).map(([scan, signal, file, result]) => ({
        id: `00000000-0000-4000-8000-0000000000${scan}`,
        userId: reporterId,
        signalId: signal,
        result,
        image: photo(file)
      }))
    )
    .onConflictDoNothing();
}

/** Keeps the development password in the gitignored .env. Quoted, because it contains "#". */
function remember(password: string) {
  const file = fileURLToPath(new URL('../../../../.env', import.meta.url));
  const line = `SEED_ADMIN_PASSWORD="${password}"`;
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const next = /^SEED_ADMIN_PASSWORD=.*$/m.test(current) ? current.replace(/^SEED_ADMIN_PASSWORD=.*$/m, () => line) : `${current.trimEnd()}\n${line}\n`;
  writeFileSync(file, next);
}

async function main() {
  const env = process.env;
  const url = env.DATABASE_URL || 'pglite://./.data/pg';
  adminPassword(env); // fail before touching the database
  if (url.startsWith('pglite://')) {
    const running = await fetch(`http://127.0.0.1:${env.PORT || 3000}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
    // The embedded database allows one process; a second writer can corrupt it.
    if (running) throw new Error('The API is running. Stop it (Ctrl+C), then run "pnpm seed:admin" again.');
  }
  const db = await openDb(url);
  try {
    const { outcome, local, password } = await seedAdmin(db, env);
    console.log(`Administrator ${outcome}: ${ADMIN_EMAIL}`);
    if (local) {
      remember(password);
      console.log(`Password: ${password}   (saved in .env as SEED_ADMIN_PASSWORD)`);
      console.log('Demo data present: 1 verified organisation, 3 signals with photos (Sofia, Plovdiv, Varna).');
    }
  } finally {
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
