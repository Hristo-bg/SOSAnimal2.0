// Per-weight imports, so only these three files ship.
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFonts } from 'expo-font';
import Camera from 'lucide-react-native/icons/camera';
import Languages from 'lucide-react-native/icons/languages';
import ListChecks from 'lucide-react-native/icons/list-checks';
import LogOut from 'lucide-react-native/icons/log-out';
import Phone from 'lucide-react-native/icons/phone';
import UserRound from 'lucide-react-native/icons/user-round';
import WifiOff from 'lucide-react-native/icons/wifi-off';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { fill, t, type Locale, type Me } from '@sos/shared';
import { API_URL, api, draftQueueFor, onSignedOut, rememberMe, restoreSession } from './src/api';
import { PolicyGate, PolicyText, SignIn, usePolicies } from './src/Auth';
import { Mine } from './src/Mine';
import { Report } from './src/Report';
import { Banner, Button, Card, CardSkeleton, ErrorBoundary, LocaleContext, Screen, T, styles, useColors, useText, type Icon } from './src/ui';

type Tab = 'report' | 'mine' | 'account';

/** Signal updates while the app is open. React Native lets us send the Origin the API expects. */
function useLiveUpdates(active: boolean, onChange: () => void) {
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 2000;
    const retry = () => {
      if (stopped) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 60_000);
    };
    async function connect() {
      try {
        const { ticket } = await api.request<{ ticket: string }>('/auth/ws-ticket', { method: 'POST', body: {} });
        if (stopped) return;
        const Socket = WebSocket as unknown as new (url: string, protocols: undefined, options: { headers: Record<string, string> }) => WebSocket;
        socket = new Socket(`${API_URL.replace(/^http/, 'ws')}/ws?ticket=${ticket}`, undefined, { headers: { Origin: 'app://sos-mobile' } });
        socket.onopen = () => (delay = 2000);
        socket.onmessage = onChange;
        socket.onclose = retry;
      } catch {
        retry();
      }
    }
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [active, onChange]);
}

const TABS: [Tab, 'navReport' | 'navMine' | 'navAccount', Icon][] = [
  ['report', 'navReport', Camera],
  ['mine', 'navMine', ListChecks],
  ['account', 'navAccount', UserRound]
];

function Account({ me, logout }: { me: Me; logout: () => void }) {
  const { tr, toggle } = useText();
  const policies = usePolicies();
  return (
    <Screen>
      <T kind="title" accessibilityRole="header">
        {tr('navAccount')}
      </T>
      <Card>
        <T kind="strong">{me.displayName}</T>
        <T kind="mono">{me.email}</T>
      </Card>
      <Banner icon={Phone} title={tr('safetyTitle')}>
        {tr('emergency')}
      </Banner>
      <Button icon={Phone} label={tr('call112')} onPress={() => void Linking.openURL('tel:112')} />
      <Button icon={Languages} label={tr('language')} onPress={toggle} />
      <T kind="heading">{tr('rulesTitle')}</T>
      <PolicyText policies={policies} />
      <Button icon={LogOut} label={tr('logout')} onPress={logout} />
    </Screen>
  );
}

function Home({ me, logout }: { me: Me; logout: () => void }) {
  const { tr } = useText();
  const colors = useColors();
  const [tab, setTab] = useState<Tab>('report');
  const [version, setVersion] = useState(0);
  const [waiting, setWaiting] = useState(0);
  const queue = useMemo(() => draftQueueFor(me.id), [me.id]);
  const changed = useCallback(() => setVersion((v) => v + 1), []);

  useLiveUpdates(true, changed);
  useEffect(() => {
    void queue.list().then((drafts) => setWaiting(drafts.length));
  }, [queue, version]);
  // Retry waiting drafts on start, on return to the app and periodically (backoff is per draft).
  useEffect(() => {
    const flush = () =>
      void queue.list().then((before) => {
        if (!before.length) return;
        return queue.flush().then(async () => {
          // A draft that was refused keeps the count but must still refresh the screens.
          if (JSON.stringify(await queue.list()) !== JSON.stringify(before)) changed();
        });
      });
    flush();
    const timer = setInterval(flush, 15_000);
    const state = AppState.addEventListener('change', (s) => s === 'active' && flush());
    return () => {
      clearInterval(timer);
      state.remove();
    };
  }, [queue, changed]);

  return (
    <View style={styles.fill}>
      {waiting > 0 && (
        <Pressable accessibilityRole="button" onPress={() => setTab('mine')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16, backgroundColor: colors.stone }}>
          <WifiOff size={20} color={colors.ink} />
          <T kind="strong" style={styles.fill}>
            {fill(tr('queuedCount'), { n: waiting })}
          </T>
        </Pressable>
      )}
      <View style={styles.fill}>
        <ErrorBoundary key={tab} message={tr('crashed')} retry={tr('retry')}>
          {/* Report stays mounted so a half-filled form survives a tab switch. */}
          <View style={[styles.fill, tab !== 'report' && { display: 'none' }]}>
            <Report queue={queue} active={tab === 'report'} version={version} onQueueChanged={changed} />
          </View>
          {tab === 'mine' && <Mine queue={queue} version={version} onQueueChanged={changed} onReport={() => setTab('report')} />}
          {tab === 'account' && <Account me={me} logout={logout} />}
        </ErrorBoundary>
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
        {TABS.map(([id, label, IconView]) => {
          const on = tab === id;
          return (
            <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(id)} style={{ flex: 1, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4, borderTopWidth: 4, borderTopColor: on ? colors.brandInk : 'transparent', backgroundColor: on ? colors.brandTint : 'transparent' }}>
              <IconView size={24} color={on ? colors.brandInk : colors.muted} strokeWidth={2} />
              <T kind="muted" numberOfLines={1} style={{ color: on ? colors.brandInk : colors.muted, fontSize: 13 }}>
                {tr(label)}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Root() {
  const { tr } = useText();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    onSignedOut(() => setMe(null));
    void restoreSession().then(setMe, () => setMe(null));
  }, []);
  // A newly published policy version has to show up without a restart.
  useEffect(() => {
    const state = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !api.tokens()) return;
      api.request<Me>('/auth/me').then(
        (fresh) => {
          setMe(fresh);
          void rememberMe(fresh);
        },
        () => {}
      );
    });
    return () => state.remove();
  }, []);

  const logout = () => {
    const refreshToken = api.tokens()?.refreshToken;
    if (refreshToken) void api.request('/auth/logout', { method: 'POST', body: { refreshToken } }).catch(() => {});
    api.setTokens(null);
  };

  if (me === undefined) {
    return (
      <Screen>
        <T kind="muted">{tr('loading')}</T>
        <CardSkeleton />
      </Screen>
    );
  }
  if (!me) return <SignIn onSignedIn={setMe} />;
  if (me.policyRequired) return <PolicyGate onAccepted={setMe} onCancel={logout} />;
  return <Home me={me} logout={logout} />;
}

export default function App() {
  const [locale, setLocale] = useState<Locale>('bg');
  const [fontsReady, fontError] = useFonts({ IBMPlexSans_400Regular, IBMPlexSans_500Medium, JetBrainsMono_400Regular });
  const colors = useColors();

  useEffect(() => {
    void AsyncStorage.getItem('sos.locale').then((v) => v === 'en' && setLocale('en'));
  }, []);
  const toggle = () => {
    const next = locale === 'bg' ? 'en' : 'bg';
    setLocale(next);
    void AsyncStorage.setItem('sos.locale', next);
  };

  if (!fontsReady && !fontError) return null;
  return (
    <SafeAreaProvider>
      <LocaleContext.Provider value={{ locale, toggle }}>
        <SafeAreaView style={[styles.fill, { backgroundColor: colors.paper }]}>
          <StatusBar style="auto" />
          <ErrorBoundary message={t(locale, 'crashed')} retry={t(locale, 'retry')}>
            <Root />
          </ErrorBoundary>
        </SafeAreaView>
      </LocaleContext.Provider>
    </SafeAreaProvider>
  );
}
