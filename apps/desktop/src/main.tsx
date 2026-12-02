import Building2 from 'lucide-react/icons/building-2';
import FolderCheck from 'lucide-react/icons/folder-check';
import Gauge from 'lucide-react/icons/gauge';
import Languages from 'lucide-react/icons/languages';
import LogOut from 'lucide-react/icons/log-out';
import MapIcon from 'lucide-react/icons/map';
import Moon from 'lucide-react/icons/moon';
import Radio from 'lucide-react/icons/radio';
import Search from 'lucide-react/icons/search';
import Settings from 'lucide-react/icons/settings';
import ScrollText from 'lucide-react/icons/scroll-text';
import Sun from 'lucide-react/icons/sun';
import UserRound from 'lucide-react/icons/user-round';
import Users from 'lucide-react/icons/users';
import { MotionConfig, motion } from 'motion/react';
import { StrictMode, useCallback, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster, toast } from 'sonner';
import 'sonner/dist/styles.css';
import { fill, oblastName, t, type Locale, type Me, type ReportCondition, type SignalDetail, type TKey } from '@sos/shared';
import { BrandMark, ErrorBoundary } from '@sos/shared/src/web-ui';
import { Account, Logs, Organisations, Spending, Team } from './admin';
import { Session, api, setSignedOutHandler, useLiveSignals } from './app';
import { PolicyGate, SignIn } from './auth';
import { CommandPalette } from './palette';
import { Workspace } from './queue';
import { Regions } from './regions';
import { Menu, TRANSITION, TipProvider } from './ui';
import './style.css';

type PageId = 'queue' | 'regions' | 'cases' | 'orgs' | 'logs' | 'limits' | 'team' | 'account';

const NAV: Record<PageId, [TKey, ComponentType<{ size?: number; 'aria-hidden'?: boolean }>]> = {
  queue: ['navLive', Radio],
  regions: ['navRegions', MapIcon],
  cases: ['navOrgCases', FolderCheck],
  orgs: ['navApproval', Building2],
  logs: ['navLogs', ScrollText],
  limits: ['navLimits', Gauge],
  team: ['navTeam', Users],
  account: ['navAccount', UserRound]
};

function pagesFor(me: Me): PageId[] {
  if (me.role === 'super_admin') return ['queue', 'regions', 'orgs', 'logs', 'limits', 'account'];
  if (me.organization?.status !== 'verified') return ['queue', 'account'];
  return me.role === 'org_admin' ? ['queue', 'regions', 'cases', 'team', 'account'] : ['queue', 'regions', 'cases', 'account'];
}

type Prefs = { dark: boolean; toggleTheme: () => void; toggleLanguage: () => void; logout: () => void };

function Shell({ me, locale, prefs }: { me: Me; locale: Locale; prefs: Prefs }) {
  const [page, setPage] = useState<PageId>('queue');
  const [oblast, setOblast] = useState('');
  const [condition, setCondition] = useState<ReportCondition | ''>('');
  const [selected, setSelected] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [version, setVersion] = useState(0);
  const [alert, setAlert] = useState(false);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const showSignal = useCallback((id: string) => {
    setSelected(id);
    setPage('queue');
    setAlert(false);
  }, []);

  // One socket for the whole session, so an alert arrives whichever page is open.
  const live = useLiveSignals((type, id) => {
    bump();
    if (type !== 'signal.new' || !id) return;
    setAlert(true);
    // The event carries only an id; the place comes through the normal, access-checked request.
    api.request<SignalDetail>(`/signals/${id}`).then(
      (signal) => {
        const message = fill(t(locale, 'toastNewIn'), { place: signal.city || oblastName(signal.oblast, locale) });
        toast(message, { action: { label: t(locale, 'openById'), onClick: () => showSignal(id) } });
        new Notification(message);
      },
      () => toast(t(locale, 'newSignal'))
    );
  });
  useEffect(() => void Notification.requestPermission(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+K, or Cmd+K on macOS. `code` also matches a Cyrillic keyboard layout.
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyK' || e.key === 'k')) {
        e.preventDefault();
        setPalette((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const open = (id: PageId) => {
    setPage(id);
    if (id === 'queue') setAlert(false);
  };
  const filters = { oblast, setOblast, condition, setCondition, selected, setSelected };
  const workspace = (mode: 'live' | 'mine') => <Workspace key={mode} mode={mode} filters={filters} goToQueue={() => open('queue')} />;
  const openOblast = (code: string) => {
    setOblast(code);
    setSelected(null);
    open('queue');
  };
  const content = {
    queue: () => workspace('live'),
    cases: () => workspace('mine'),
    regions: () => <Regions onOpen={openOblast} onOpenSignal={showSignal} />,
    orgs: () => <Organisations />,
    logs: () => <Logs />,
    limits: () => <Spending />,
    team: () => <Team />,
    account: () => <Account />
  }[page];

  return (
    <Session.Provider value={{ locale, me, version, bump, live, dark: prefs.dark }}>
      <div className="grid h-screen grid-cols-[232px_minmax(0,1fr)]">
        <aside className="border-line bg-surface flex min-h-0 flex-col border-r p-3">
          <p className="flex items-center gap-2 px-3 py-2 font-medium">
            <BrandMark />
            {t(locale, 'appName')}
          </p>
          <button className="btn btn-sm mt-3 justify-between" onClick={() => setPalette(true)}>
            <span className="flex items-center gap-2">
              <Search size={16} aria-hidden />
              {t(locale, 'commands')}
            </span>
            <span className="mono text-muted">Ctrl K</span>
          </button>
          <nav className="mt-3 grid gap-1">
            {pagesFor(me).map((id) => {
              const [label, Icon] = NAV[id];
              return (
                <button key={id} className="nav-item" aria-current={page === id ? 'page' : undefined} onClick={() => open(id)}>
                  {page === id && <motion.span layoutId="nav" transition={TRANSITION} className="bg-brand-tint !absolute inset-0 rounded-[8px]" />}
                  <Icon size={16} aria-hidden />
                  <span className="min-w-0 flex-1">{t(locale, label)}</span>
                  {id === 'queue' && alert && <span className="dot" role="status" aria-label={t(locale, 'newSignal')} />}
                </button>
              );
            })}
          </nav>
          <div className="mt-auto">
            <Menu
              trigger={
                <button className="nav-item" aria-label={t(locale, 'preferences')}>
                  <Settings size={16} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{me.organization?.name ?? me.displayName}</span>
                    <span className="block text-xs">{t(locale, 'preferences')}</span>
                  </span>
                </button>
              }
              items={[
                { label: t(locale, 'language'), icon: <Languages size={16} aria-hidden />, onSelect: prefs.toggleLanguage },
                { label: `${t(locale, 'theme')}: ${t(locale, prefs.dark ? 'themeLight' : 'themeDark')}`, icon: prefs.dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />, onSelect: prefs.toggleTheme },
                { label: t(locale, 'logout'), icon: <LogOut size={16} aria-hidden />, onSelect: prefs.logout }
              ]}
            />
          </div>
        </aside>
        <main className="min-h-0 min-w-0">
          <ErrorBoundary locale={locale} key={page}>
            {content()}
          </ErrorBoundary>
        </main>
      </div>
      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        actions={{
          openSignal: showSignal,
          openOblast,
          filterCondition: (c) => {
            setCondition(c);
            setSelected(null);
            open('queue');
          },
          toggleTheme: prefs.toggleTheme,
          toggleLanguage: prefs.toggleLanguage
        }}
      />
    </Session.Provider>
  );
}

function App() {
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('locale') === 'en' ? 'en' : 'bg'));
  // Dark is the default on a dispatch screen.
  const [dark, setDark] = useState(() => localStorage.getItem('theme') !== 'light');
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => void setSignedOutHandler(() => setMe(null)), []);
  useEffect(() => {
    localStorage.setItem('locale', locale);
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  const logout = () => {
    const refreshToken = api.tokens()?.refreshToken;
    if (refreshToken) void api.request('/auth/logout', { method: 'POST', body: { refreshToken } }).catch(() => {});
    api.setTokens(null);
  };

  const preferences = (
    <>
      <button className="nav-item" onClick={() => setLocale(locale === 'bg' ? 'en' : 'bg')}>
        <Languages size={16} aria-hidden />
        {t(locale, 'language')}
      </button>
      <button className="nav-item" aria-pressed={dark} onClick={() => setDark(!dark)}>
        {dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
        {t(locale, 'theme')}: {t(locale, dark ? 'themeLight' : 'themeDark')}
      </button>
    </>
  );

  if (!me || me.policyRequired || me.role === 'citizen') {
    return (
      <>
        <div className="absolute top-4 right-4 flex gap-1 whitespace-nowrap">{preferences}</div>
        {!me ? (
          <SignIn locale={locale} onSignedIn={setMe} />
        ) : me.policyRequired ? (
          <PolicyGate locale={locale} onAccepted={setMe} onCancel={logout} />
        ) : (
          <main className="p-12 pt-24">
            <p className="banner max-w-xl">{t(locale, 'citizenOnDesktop')}</p>
            <button className="btn mt-4" onClick={logout}>{t(locale, 'logout')}</button>
          </main>
        )}
      </>
    );
  }

  return <Shell me={me} locale={locale} prefs={{ dark, logout, toggleTheme: () => setDark((d) => !d), toggleLanguage: () => setLocale((l) => (l === 'bg' ? 'en' : 'bg')) }} />;
}

function Root() {
  return (
    <MotionConfig reducedMotion="user">
      <TipProvider delayDuration={300}>
        <App />
        <Toaster position="bottom-right" visibleToasts={3} />
      </TipProvider>
    </MotionConfig>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
