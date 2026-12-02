import * as AccordionP from '@radix-ui/react-accordion';
import * as TabsP from '@radix-ui/react-tabs';
import { MotionConfig, motion } from 'motion/react';
import { StrictMode, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import ArrowRight from 'lucide-react/icons/arrow-right';
import ChevronDown from 'lucide-react/icons/chevron-down';
import Smartphone from 'lucide-react/icons/smartphone';
import Download from 'lucide-react/icons/download';
import MapPin from 'lucide-react/icons/map-pin';
import Phone from 'lucide-react/icons/phone';
import {
  POLICIES,
  REPORT_CONDITIONS,
  createApi,
  fill,
  errorText,
  formatBytes,
  formatCoords,
  oblastName,
  t,
  type Locale,
  type PolicySet,
  type SignalStatus,
  type TKey
} from '@sos/shared';
import { BrandMark, ConditionTag, CopyButton, ErrorBoundary, Failed, Skeleton, StatusTag, errorCode, useLoad } from '@sos/shared/src/web-ui';
import credits from './credits.json';
import './style.css';

const CoverageMap = lazy(() => import('./coverage'));
const EASE = [0.22, 1, 0.36, 1] as const;
const image = (name: string) => `./images/${name}.webp`;

/** Fades a section in the first time it is scrolled to. MotionConfig honours reduced motion. */
const Reveal = ({ children, className, id }: { children: ReactNode; className?: string; id?: string }) => (
  <motion.section id={id} className={className} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -64px 0px' }} transition={{ duration: 0.3, ease: EASE }}>
    {children}
  </motion.section>
);

const api = createApi({ baseUrl: import.meta.env.VITE_API_URL ?? 'http://localhost:3000' });
const REPO: string = import.meta.env.VITE_GITHUB_REPO ?? '';

interface Policies {
  version: string;
  rules: Record<Locale, string[]>;
  documents: Record<Locale, PolicySet['documents']>;
}

interface Asset {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string;
}

interface Release {
  tag_name: string;
  assets: Asset[];
}

/** `null` means nothing has been published, which is different from failing to ask. */
function useRelease() {
  return useLoad<{ release: Release | null }>(async () => {
    if (!REPO) return { release: null };
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) return { release: null };
    if (!response.ok) throw new Error('release lookup failed');
    return { release: (await response.json()) as Release };
  }, []);
}

type ReleaseState = ReturnType<typeof useRelease>;
const apkOf = (r: ReleaseState) => r.data?.release?.assets.find((a) => a.name.endsWith('.apk'));
const exeOf = (r: ReleaseState) => r.data?.release?.assets.find((a) => a.name.endsWith('.exe'));

const EXAMPLES = [
  { id: 'sofia', photo: 'dog', oblast: 'BG-22', city: ['София', 'Sofia'], lat: 42.6977, lng: 23.3219, condition: 'wounded', urgency: 4, title: 'exSofiaTitle', note: 'exSofiaNote' },
  { id: 'plovdiv', photo: 'stork', oblast: 'BG-16', city: ['Пловдив', 'Plovdiv'], lat: 42.1354, lng: 24.7453, condition: 'distressed', urgency: 3, title: 'exPlovdivTitle', note: 'exPlovdivNote' },
  { id: 'varna', photo: 'hedgehog', oblast: 'BG-03', city: ['Варна', 'Varna'], lat: 43.2141, lng: 27.9147, condition: 'distressed', urgency: 3, title: 'exVarnaTitle', note: 'exVarnaNote' }
] as const;

const STAGES: { id: 'exScan' | 'exDispatched' | 'exRescued'; status: SignalStatus; reached: number }[] = [
  { id: 'exScan', status: 'PENDING', reached: 0 },
  { id: 'exDispatched', status: 'EN_ROUTE', reached: 2 },
  { id: 'exRescued', status: 'RESOLVED', reached: 3 }
];
const TIMELINE: SignalStatus[] = ['PENDING', 'CLAIMED', 'EN_ROUTE', 'RESOLVED'];

function Switch({ value, onChange, options, label, id }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string; id: string }) {
  return (
    <TabsP.Root value={value} onValueChange={onChange}>
      <TabsP.List className="seg" aria-label={label}>
        {options.map(([v, text]) => (
          <TabsP.Trigger key={v} value={v} className="relative">
            {v === value && <motion.span layoutId={id} transition={{ duration: 0.22, ease: EASE }} className="bg-brand-tint absolute inset-0 rounded-[8px]" />}
            <span className={`relative ${v === value ? 'text-brand-ink font-medium' : ''}`}>{text}</span>
          </TabsP.Trigger>
        ))}
      </TabsP.List>
    </TabsP.Root>
  );
}

/** An interactive illustration of what a signal carries. Labelled as example data. */
function SignalPreview({ locale }: { locale: Locale }) {
  const [city, setCity] = useState('sofia');
  const [stage, setStage] = useState('exScan');
  const example = EXAMPLES.find((e) => e.id === city)!;
  const current = STAGES.find((s) => s.id === stage)!;
  const cityName = example.city[locale === 'bg' ? 0 : 1];
  return (
    <figure className="card p-0">
      <div className="border-line flex flex-wrap items-center justify-between gap-2 border-b p-3">
        <Switch id="city" label={t(locale, 'city')} value={city} onChange={setCity} options={EXAMPLES.map((e) => [e.id, e.city[locale === 'bg' ? 0 : 1]])} />
        <StatusTag locale={locale} status={current.status} />
      </div>
      <motion.div key={city + stage} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: EASE }} className="grid gap-4 p-4 sm:grid-cols-[160px_minmax(0,1fr)]">
        <img src={image(example.photo)} alt={t(locale, example.title)} className="h-40 w-full rounded-[12px] object-cover sm:h-full" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ConditionTag locale={locale} condition={example.condition} />
            <span className="tag mono">
              {t(locale, 'urgency')} {example.urgency}/5
            </span>
          </div>
          <h3 className="mt-2 text-lg">{t(locale, example.title)}</h3>
          <p className="mono text-muted mt-1 flex items-center gap-2">
            <MapPin size={16} aria-hidden />
            {formatCoords(example.lat, example.lng)}
          </p>
          <p className="text-muted text-sm">
            {cityName}, {oblastName(example.oblast, locale)}
          </p>
          <p className="bg-stone mt-3 rounded-[8px] p-3 text-sm">{t(locale, example.note)}</p>
        </div>
        <ol className="grid grid-cols-4 gap-1 sm:col-span-2">
          {TIMELINE.map((step, i) => (
            <li key={step} className="min-w-0">
              <span className={`block h-1 rounded-[2px] ${i <= current.reached ? 'bg-brand' : 'bg-stone'}`} />
              <span className={`mt-2 block text-xs break-words ${i <= current.reached ? '' : 'text-muted'}`}>{t(locale, `status_${step}`)}</span>
            </li>
          ))}
        </ol>
        <p className="text-muted text-sm sm:col-span-2">{current.reached > 0 ? `${t(locale, 'claimedBy')}: ${t(locale, 'exOrg')}` : t(locale, 'triageDisclaimer')}</p>
      </motion.div>
      <div className="border-line flex flex-wrap items-center justify-between gap-2 border-t p-3">
        <Switch id="stage" label={t(locale, 'timelineLabel')} value={stage} onChange={setStage} options={STAGES.map((s) => [s.id, t(locale, s.id)])} />
        <figcaption className="text-muted text-sm">{t(locale, 'exampleData')}</figcaption>
      </div>
    </figure>
  );
}

function Hero({ locale, release }: { locale: Locale; release: ReleaseState }) {
  const apk = apkOf(release);
  return (
    <section className="grid items-start gap-12 py-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:py-16">
      <div>
        <h1 className="max-w-2xl text-2xl sm:text-4xl xl:text-5xl">{t(locale, 'headline')}</h1>
        <p className="text-muted mt-6 max-w-xl text-lg">{t(locale, 'intro')}</p>
        <div className="mt-8 flex flex-col items-start gap-4">
          {apk ? (
            <a className="btn btn-primary btn-lg" href={apk.browser_download_url}>
              <Download size={20} aria-hidden />
              {t(locale, 'getAndroid')}
            </a>
          ) : (
            // Nothing published yet: the button still leads somewhere real.
            <a className="btn btn-primary btn-lg" href="#/downloads">
              <Smartphone size={20} aria-hidden />
              {t(locale, 'viewMobile')}
            </a>
          )}
          <a className="link inline-flex items-center gap-2" href="#/downloads">
            {t(locale, 'downloadDesktop')}
            <ArrowRight size={16} aria-hidden />
          </a>
        </div>
        <div className="banner mt-8 max-w-xl">
          <Phone size={16} aria-hidden />
          <p className="min-w-0 flex-1 text-sm">{t(locale, 'emergency')}</p>
        </div>
      </div>
      <div className="grid gap-4">
        <div className="relative pr-12 pb-6 sm:pr-16">
          <img src={image('hero')} alt={t(locale, 'heroAlt')} className="aspect-[4/3] w-full rounded-[16px] object-cover" />
          <img src={image('app-preview')} alt={t(locale, 'appPreviewAlt')} className="border-ink absolute right-0 bottom-0 w-24 rounded-[16px] border-4 sm:w-40 sm:rounded-[24px] sm:border-[6px]" />
        </div>
        <SignalPreview locale={locale} />
      </div>
    </section>
  );
}

function Workflow({ locale }: { locale: Locale }) {
  const steps: [TKey, TKey, string, TKey, string][] = [
    ['step1Title', 'how1', 'dog', 'step1Badge', formatCoords(42.6977, 23.3219)],
    ['step2Title', 'how2Safety', 'hedgehog', 'step2Badge', `${t(locale, 'condition_distressed')} · 3/5`],
    ['step3Title', 'how3Dispatch', 'vet', 'step3Badge', t(locale, 'status_CLAIMED')]
  ];
  return (
    <Reveal id="how" className="border-line border-t py-16">
      <h2 className="text-2xl">{t(locale, 'howTitle')}</h2>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {steps.map(([title, body, photo, badge, value], i) => (
          <li key={title} className="card overflow-hidden p-0">
            <div className="relative">
              <img src={image(photo)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
              <div className="bg-surface border-line absolute bottom-3 left-3 max-w-[calc(100%-24px)] rounded-[8px] border px-3 py-2">
                <p className="text-muted text-xs">{t(locale, badge)}</p>
                <p className="mono">{value}</p>
              </div>
            </div>
            <div className="p-4">
              <span className="mono text-brand-ink">0{i + 1}</span>
              <h3 className="mt-1 text-lg">{t(locale, title)}</h3>
              <p className="text-muted mt-2">{t(locale, body)}</p>
            </div>
          </li>
        ))}
      </ol>
    </Reveal>
  );
}

const SPECIES = [
  ['dog', 'speciesDog', 'speciesDogNote'],
  ['cat', 'speciesCat', 'speciesCatNote'],
  ['stork', 'speciesStork', 'speciesStorkNote'],
  ['hedgehog', 'speciesHedgehog', 'speciesHedgehogNote']
] as const;

function Covered({ locale }: { locale: Locale }) {
  return (
    <Reveal className="border-line border-t py-16">
      <h2 className="text-2xl">{t(locale, 'coverTitle')}</h2>
      <p className="text-muted mt-2 max-w-2xl">{t(locale, 'coverIntro')}</p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SPECIES.map(([photo, name, note]) => (
          <li key={photo}>
            <img src={image(photo)} alt={t(locale, name)} loading="lazy" className="aspect-square w-full rounded-[16px] object-cover" />
            <h3 className="mt-3 text-lg">{t(locale, name)}</h3>
            <p className="text-muted mt-1">{t(locale, note)}</p>
          </li>
        ))}
      </ul>
      <h3 className="mt-12 text-lg">{t(locale, 'conditionGuide')}</h3>
      <dl className="mt-4 grid gap-4 md:grid-cols-3">
        {REPORT_CONDITIONS.map((condition) => (
          <div key={condition} className="card">
            <dt>
              <ConditionTag locale={locale} condition={condition} />
            </dt>
            <dd className="mt-2">{t(locale, `condHint_${condition}`)}</dd>
          </div>
        ))}
      </dl>
    </Reveal>
  );
}

function Coverage({ locale, orgs }: { locale: Locale; orgs: { oblast: string }[] | null }) {
  const counts = useMemo(() => {
    if (!orgs) return null;
    const map = new Map<string, number>();
    for (const org of orgs) map.set(org.oblast, (map.get(org.oblast) ?? 0) + 1);
    return map;
  }, [orgs]);
  // The map is fetched only when the visitor gets near it.
  const [near, setNear] = useState(false);
  return (
    <motion.section className="border-line border-t py-16" onViewportEnter={() => setNear(true)} viewport={{ once: true, margin: '400px' }}>
      <h2 className="text-2xl">{t(locale, 'coverageTitle')}</h2>
      <p className="text-muted mt-2 max-w-2xl">{t(locale, 'coverageIntro')}</p>
      <div className="mt-4 mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <span className="region region-covered" aria-hidden />
          {t(locale, 'covered')}
        </span>
        <span className="flex items-center gap-2">
          <span className="region" aria-hidden />
          {t(locale, 'notCovered')}
        </span>
        <span className="text-muted">{counts ? fill(t(locale, 'coveredCount'), { n: counts.size }) : t(locale, 'coverageUnknown')}</span>
      </div>
      {near ? (
        <Suspense fallback={<Skeleton rows={1} height={480} label={t(locale, 'loading')} />}>
          <CoverageMap locale={locale} counts={counts} />
        </Suspense>
      ) : (
        <div className="bg-stone h-[480px] rounded-[16px]" />
      )}
    </motion.section>
  );
}

function DownloadRow({ locale, title, asset, tag, requires }: { locale: Locale; title: string; asset?: Asset; tag?: string; requires: string }) {
  const digest = asset?.digest?.replace(/^sha256:/, '');
  const missing = t(locale, 'comingSoon');
  return (
    <article className="card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg">{title}</h3>
        {asset ? (
          <a className="btn" href={asset.browser_download_url}>
            <Download size={16} aria-hidden />
            {t(locale, 'download')}
          </a>
        ) : (
          <span className="tag tag-distressed">{missing}</span>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-[minmax(96px,max-content)_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">{t(locale, 'version')}</dt>
        <dd className="mono">{asset ? tag : '—'}</dd>
        <dt className="text-muted">{t(locale, 'fileSize')}</dt>
        <dd className="mono">{asset ? formatBytes(asset.size) : '—'}</dd>
        <dt className="text-muted">{t(locale, 'requires')}</dt>
        <dd>{requires}</dd>
        <dt className="text-muted">SHA-256</dt>
        <dd className="min-w-0">
          {digest ? (
            <div className="flex flex-wrap items-start gap-2">
              <code className="mono min-w-0 flex-1 break-all">{digest}</code>
              <CopyButton locale={locale} value={digest} />
            </div>
          ) : (
            <span className="mono">—</span>
          )}
        </dd>
      </dl>
    </article>
  );
}

function Downloads({ locale, release }: { locale: Locale; release: ReleaseState }) {
  const tag = release.data?.release?.tag_name;
  const sums = release.data?.release?.assets.find((a) => a.name === 'SHA256SUMS.txt');
  return (
    <section id="downloads" className="border-line scroll-mt-4 border-t py-16">
      <h2 className="text-2xl">{t(locale, 'downloadsTitle')}</h2>
      <p className="text-muted mt-2">{t(locale, 'downloadsIntro')}</p>
      <div className="mt-8">
        {release.error ? (
          <Failed locale={locale} code="network" retry={release.reload} />
        ) : release.loading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton rows={1} height={216} label={t(locale, 'loading')} />
            <Skeleton rows={1} height={216} label={t(locale, 'loading')} />
          </div>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <DownloadRow locale={locale} title={t(locale, 'androidApp')} asset={apkOf(release)} tag={tag} requires={t(locale, 'minAndroid')} />
            <DownloadRow locale={locale} title={t(locale, 'windowsApp')} asset={exeOf(release)} tag={tag} requires={t(locale, 'minWindows')} />
          </div>
        )}
      </div>
      <p className="text-muted mt-4 text-sm">
        {t(locale, 'verifyHint')} <code className="mono mt-1 block break-words">certutil -hashfile &lt;file&gt; SHA256</code>
      </p>
      {sums && (
        <a className="link mt-2 inline-block text-sm" href={sums.browser_download_url}>
          {t(locale, 'checksums')}
        </a>
      )}
    </section>
  );
}

interface PublicOrg {
  id: string;
  name: string;
  kind: string;
  oblast: string;
  city: string;
  phone: string;
}

function Organisations({ locale, orgs }: { locale: Locale; orgs: ReturnType<typeof useLoad<{ items: PublicOrg[] }>> }) {
  const stats = useLoad(() => api.request<{ total: number; resolved: number; verifiedOrgs: number }>('/public/stats'), []);
  return (
    <section className="border-line border-t py-16">
      <h2 className="text-2xl">{t(locale, 'verifiedOrgs')}</h2>
      {/* Real counts only, as a sentence. */}
      <div className="text-muted mt-2" aria-live="polite">
        {stats.error ? (
          <p>{t(locale, 'statsError')}</p>
        ) : !stats.data ? (
          <Skeleton rows={1} height={24} label={t(locale, 'loading')} />
        ) : stats.data.total === 0 ? (
          <p>{t(locale, 'statsEmpty')}</p>
        ) : (
          <p>
            <span className="mono">{stats.data.total}</span> {t(locale, 'totalSignals')}, <span className="mono">{stats.data.resolved}</span> {t(locale, 'resolvedSignals')}
          </p>
        )}
      </div>
      <div className="mt-8">
        {orgs.error ? (
          <Failed locale={locale} code={orgs.error} retry={orgs.reload} />
        ) : !orgs.data ? (
          <Skeleton height={72} label={t(locale, 'loading')} />
        ) : orgs.data.items.length === 0 ? (
          <p className="card max-w-xl">{t(locale, 'noVerifiedOrgs')}</p>
        ) : (
          <ul className="border-line border-t">
            {orgs.data.items.map((org) => (
              <li key={org.id} className="border-line grid gap-2 border-b py-4 sm:grid-cols-[2fr_1fr_max-content] sm:items-center sm:gap-4">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{org.name}</span>
                  <span className="text-muted block text-sm">{t(locale, `kind_${org.kind}` as TKey)}</span>
                </span>
                <span className="text-sm">
                  {org.city}, {oblastName(org.oblast, locale)}
                </span>
                <a className="mono link justify-self-start" href={`tel:${org.phone.replaceAll(' ', '')}`}>
                  {org.phone}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

const DOCS = ['welfare', 'terms', 'privacy'] as const;

/** The text ships with the page. The API can only add a newer version number and rules summary. */
const BUNDLED: Policies = {
  version: POLICIES.bg.version,
  rules: { bg: POLICIES.bg.rules, en: POLICIES.en.rules },
  documents: { bg: POLICIES.bg.documents, en: POLICIES.en.documents }
};

function Legal({ locale, id }: { locale: Locale; id: (typeof DOCS)[number] }) {
  const [data, setData] = useState(BUNDLED);
  useEffect(() => {
    api.request<Policies>('/public/policies', { retries: 0 }).then(
      (live) => setData({ ...BUNDLED, version: live.version, rules: live.rules }),
      () => {}
    );
  }, []);
  const document = data.documents[locale].find((d) => d.id === id)!;
  return (
    <div className="grid items-start gap-8 py-12 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-16">
      <nav aria-label={t(locale, 'legalContents')} className="grid gap-1 lg:sticky lg:top-8">
        {DOCS.map((doc) => (
          <a key={doc} href={`#/${doc}`} aria-current={doc === id ? 'page' : undefined} className={`rounded-[8px] px-3 py-2 ${doc === id ? 'bg-brand-tint text-brand-ink font-medium' : 'text-muted'}`}>
            {t(locale, doc)}
          </a>
        ))}
        <span className="mono text-muted px-3 py-2">v{data.version}</span>
      </nav>

      <article key={id} className="enter max-w-[68ch]">
        <div className="banner flex-wrap">
          <Phone size={16} aria-hidden />
          <div className="min-w-48 flex-1">
            <p className="font-medium">{t(locale, 'safetyTitle')}</p>
            <p className="mt-1 text-sm">{t(locale, 'emergency')}</p>
          </div>
          <a className="btn btn-sm" href="tel:112">
            {t(locale, 'call112')}
          </a>
        </div>
        <h1 className="mt-8 text-3xl">{document.title}</h1>
        {id === 'welfare' && (
          <ol className="card mt-6 p-0">
            {data.rules[locale].map((rule, i) => (
              <li key={rule} className="border-line flex gap-4 border-b px-4 py-3 last:border-b-0">
                <span className="mono text-brand-ink">0{i + 1}</span>
                <span>{rule}</span>
              </li>
            ))}
          </ol>
        )}
        {document.sections.map((section) => (
          <section key={section.heading} className="mt-8">
            <h2 className="text-xl">{section.heading}</h2>
            <p className="mt-2 leading-7">{section.body}</p>
          </section>
        ))}
      </article>
    </div>
  );
}

function Verify({ locale, token }: { locale: Locale; token: string }) {
  const [state, setState] = useState<'busy' | 'ok' | string>('busy');
  const sent = useRef(false);
  useEffect(() => {
    // The token is single use, so React's development double effect must not send it twice.
    if (sent.current) return;
    sent.current = true;
    api.request('/auth/verify-email', { method: 'POST', body: { token } }).then(
      () => setState('ok'),
      (error) => setState(errorCode(error))
    );
  }, [token]);
  return (
    <section className="max-w-xl py-24" aria-live="polite">
      {state === 'busy' && (
        <>
          <h1 className="mb-4 text-3xl">{t(locale, 'verifying')}</h1>
          <Skeleton rows={1} height={24} label={t(locale, 'loading')} />
        </>
      )}
      {state === 'ok' && <h1 className="enter text-3xl">{t(locale, 'verified')}</h1>}
      {state !== 'ok' && state !== 'busy' && (
        <p className="banner">{errorText(locale, state)}</p>
      )}
    </section>
  );
}

function Home({ locale, section }: { locale: Locale; section: string }) {
  const release = useRelease();
  const orgs = useLoad(() => api.request<{ items: PublicOrg[] }>('/public/orgs'), []);
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView({ behavior: 'smooth' });
    else scrollTo(0, 0);
  }, [section]);
  return (
    <>
      <Hero locale={locale} release={release} />
      <Workflow locale={locale} />
      <Covered locale={locale} />
      <Coverage locale={locale} orgs={orgs.data?.items ?? null} />
      <Downloads locale={locale} release={release} />
      <Organisations locale={locale} orgs={orgs} />
    </>
  );
}

function App() {
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('locale') === 'en' ? 'en' : 'bg'));
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  useEffect(() => {
    localStorage.setItem('locale', locale);
    document.documentElement.lang = locale;
    document.title = `${t(locale, 'appName')} — ${t(locale, 'brandSub')}`;
  }, [locale]);

  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const legal = DOCS.find((d) => d === path);
  const page =
    path === 'verify' ? (
      <Verify locale={locale} token={new URLSearchParams(query).get('token') ?? ''} />
    ) : legal ? (
      <Legal locale={locale} id={legal} />
    ) : (
      <Home locale={locale} section={path === 'how' || path === 'downloads' ? path : ''} />
    );

  const links: [string, TKey, boolean][] = [
    ['#/how', 'navHow', path === 'how'],
    ['#/downloads', 'navDownloads', path === 'downloads'],
    ['#/welfare', 'navRules', Boolean(legal)]
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <header className="border-line flex flex-wrap items-center gap-x-8 gap-y-3 border-b py-4">
        <a href="#/" className="flex items-center gap-2 font-medium">
          <BrandMark />
          <span>
            {t(locale, 'appName')} <span className="text-muted hidden sm:inline">{t(locale, 'brandSub')}</span>
          </span>
        </a>
        <nav className="order-last flex w-full flex-wrap gap-x-6 gap-y-2 text-sm md:order-none md:w-auto">
          {links.map(([href, key, active]) => (
            <a key={href} href={href} aria-current={active ? 'page' : undefined} className={active ? 'text-brand-ink font-medium underline underline-offset-8' : 'text-muted hover:text-brand-ink'}>
              {t(locale, key)}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <div className="seg" role="group" aria-label="BG | EN">
            {(['bg', 'en'] as const).map((l) => (
              <button key={l} lang={l} aria-pressed={locale === l} onClick={() => setLocale(l)}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <a className="btn hidden sm:inline-flex" href="#/downloads">
            {t(locale, 'getApp')}
          </a>
        </div>
      </header>
      <main>
        <ErrorBoundary locale={locale} key={legal ?? (path === 'verify' ? path : 'home')}>
          {page}
        </ErrorBoundary>
      </main>
      <footer className="border-line text-muted flex flex-wrap items-center gap-x-6 gap-y-2 border-t py-8 text-sm">
        {DOCS.map((doc) => (
          <a key={doc} className="link" href={`#/${doc}`}>
            {t(locale, doc)}
          </a>
        ))}
        <span className="ml-auto">112</span>
        <AccordionP.Root type="single" collapsible className="w-full">
          <AccordionP.Item value="credits">
            <AccordionP.Header>
              <AccordionP.Trigger className="group flex cursor-pointer items-center gap-2">
                {t(locale, 'photoCredits')}
                <ChevronDown size={16} aria-hidden className="group-data-[state=open]:rotate-180" />
              </AccordionP.Trigger>
            </AccordionP.Header>
            <AccordionP.Content className="pt-3">
              <p>{t(locale, 'creditsNote')}</p>
              <ul className="mt-2 grid gap-1">
                {credits.map((c) => (
                  <li key={c.id} className="break-words">
                    <a className="link" href={c.source} rel="noreferrer" target="_blank">
                      {c.title}
                    </a>
                    {` · ${c.author} · ${c.licence}`}
                  </li>
                ))}
              </ul>
            </AccordionP.Content>
          </AccordionP.Item>
        </AccordionP.Root>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>
);
