import Check from 'lucide-react-native/icons/check';
import Languages from 'lucide-react-native/icons/languages';
import Mail from 'lucide-react-native/icons/mail';
import { useEffect, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { POLICIES, errorText, fill, type Locale, type Me, type PolicySet, type Tokens } from '@sos/shared';
import { api, rememberMe } from './api';
import { Accordion, ActionBar, Banner, Button, Card, Field, Screen, T, styles, useColors, useText } from './ui';

export const codeOf = (error: unknown) => (error as { code?: string }).code ?? 'internal';

const RESEND_COOLDOWN = 60;

interface Policies {
  version: string;
  rules: Record<Locale, string[]>;
  documents: Record<Locale, PolicySet['documents']>;
}

/** Server copy when reachable, the bundled v1.0 otherwise. */
export function usePolicies() {
  const [policies, setPolicies] = useState<Policies>({
    version: POLICIES.bg.version,
    rules: { bg: POLICIES.bg.rules, en: POLICIES.en.rules },
    documents: { bg: POLICIES.bg.documents, en: POLICIES.en.documents }
  });
  useEffect(() => {
    api.request<Policies>('/public/policies').then(setPolicies, () => {});
  }, []);
  return policies;
}

export function PolicyText({ policies }: { policies: Policies }) {
  const { locale } = useText();
  return (
    <>
      <View style={styles.gap8}>
        {policies.rules[locale].map((rule, i) => (
          <Card key={rule}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <T kind="mono">0{i + 1}</T>
              <T style={styles.fill}>{rule}</T>
            </View>
          </Card>
        ))}
      </View>
      <View>
        {policies.documents[locale].map((document) => (
          <Accordion key={document.id} title={document.title}>
            {document.sections.map((section) => (
              <View key={section.heading}>
                <T kind="strong">{section.heading}</T>
                <T kind="muted">{section.body}</T>
              </View>
            ))}
          </Accordion>
        ))}
      </View>
    </>
  );
}

/** Full screen and blocking until the current version is accepted. */
export function PolicyGate({ onAccepted, onCancel }: { onAccepted: (me: Me) => void; onCancel: () => void }) {
  const { tr, locale } = useText();
  const policies = usePolicies();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function accept() {
    setBusy(true);
    setError('');
    try {
      const me = await api.request<Me>('/auth/accept-policy', { method: 'POST', body: { version: policies.version } });
      await rememberMe(me);
      onAccepted(me);
    } catch (e) {
      setError(errorText(locale, codeOf(e)));
      setBusy(false);
    }
  }
  return (
    <>
      <Screen>
        <T kind="title" accessibilityRole="header">
          {tr('rulesTitle')}
        </T>
        <T kind="muted">{tr('rulesIntro')}</T>
        <T kind="mono">v{policies.version}</T>
        <PolicyText policies={policies} />
        {!!error && <Banner>{error}</Banner>}
      </Screen>
      <ActionBar>
        <Button kind="primary" icon={Check} label={tr('confirmAccept')} disabled={busy} onPress={accept} />
        <Button kind="quiet" label={tr('logout')} onPress={onCancel} />
      </ActionBar>
    </>
  );
}

function VerifyPending({ email, initialWait, onBack }: { email: string; initialWait: number; onBack: () => void }) {
  const { tr, locale } = useText();
  const colors = useColors();
  const [wait, setWait] = useState(initialWait);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function resend() {
    setBusy(true);
    setMessage('');
    try {
      await api.request('/auth/resend-verification', { method: 'POST', body: { email } });
      setMessage(tr('checkEmail'));
      setWait(RESEND_COOLDOWN);
    } catch (error) {
      setMessage(errorText(locale, codeOf(error)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Screen>
        <Mail size={48} color={colors.ink} strokeWidth={1.5} />
        <T kind="title" accessibilityRole="header">
          {tr('checkInbox')}
        </T>
        <T>{fill(tr('sentTo'), { email })}</T>
        {!!message && <Banner icon={Mail}>{message}</Banner>}
        <Button label={wait > 0 ? fill(tr('resendIn'), { s: wait }) : tr('resend')} disabled={busy || wait > 0} onPress={resend} />
      </Screen>
      <ActionBar>
        <Button kind="primary" label={tr('backToLogin')} onPress={onBack} />
      </ActionBar>
    </>
  );
}

export function SignIn({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const { tr, locale, toggle } = useText();
  const colors = useColors();
  const policies = usePolicies();
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState<{ wait: number } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [showPolicies, setShowPolicies] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      const errorCode = codeOf(error);
      if (errorCode === 'totp_required') setNeedsCode(true);
      if (errorCode === 'email_unverified') setPending({ wait: 0 });
      setMessage(errorText(locale, errorCode));
    } finally {
      setBusy(false);
    }
  }

  const login = () =>
    run(async () => {
      const session = await api.request<Tokens & { user: Me }>('/auth/login', { method: 'POST', body: { email, password, ...(code ? { totp: code } : {}) } });
      api.setTokens({ accessToken: session.accessToken, refreshToken: session.refreshToken });
      await rememberMe(session.user);
      onSignedIn(session.user);
    });

  const register = () =>
    run(async () => {
      await api.request('/auth/register', {
        method: 'POST',
        body: { email, password, displayName: name, locale, acceptPolicies: accepted, policyVersion: policies.version }
      });
      setRegistering(false);
      setPending({ wait: RESEND_COOLDOWN });
    });

  if (pending) {
    return (
      <VerifyPending
        email={email}
        initialWait={pending.wait}
        onBack={() => {
          setPending(null);
          setMessage('');
        }}
      />
    );
  }

  return (
    <>
      <Screen key={String(registering)}>
        <View style={{ alignSelf: 'flex-end' }}>
          <Button kind="quiet" icon={Languages} label={tr('language')} onPress={toggle} />
        </View>
        <T kind="title" accessibilityRole="header">
          {tr('headline')}
        </T>
        {registering && <Field label={tr('displayName')} value={name} onChangeText={setName} maxLength={80} />}
        <Field label={tr('email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" maxLength={254} />
        <Field label={tr('password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete={registering ? 'new-password' : 'password'} maxLength={128} />
        {needsCode && !registering && <Field label={tr('totpCode')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />}
        {registering && (
          <>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: accepted }} onPress={() => setAccepted(!accepted)} style={{ flexDirection: 'row', gap: 12, minHeight: 48 }}>
              <View style={{ width: 28, height: 28, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center', borderColor: accepted ? colors.ink : colors.muted, backgroundColor: accepted ? colors.ink : 'transparent' }}>
                {accepted && <Check size={20} color={colors.paper} strokeWidth={3} />}
              </View>
              <T style={styles.fill}>
                {tr('acceptPolicies')} (v{policies.version})
              </T>
            </Pressable>
            <Button kind="quiet" label={tr('readFull')} onPress={() => setShowPolicies(true)} />
          </>
        )}
        {!!message && <Banner>{message}</Banner>}
        <Button kind="quiet" label={tr(registering ? 'login' : 'register')} onPress={() => setRegistering(!registering)} />
      </Screen>
      <ActionBar>
        <Button
          kind="primary"
          label={tr(registering ? 'register' : 'login')}
          disabled={busy || !email || password.length < (registering ? 12 : 1) || (registering && (!accepted || name.trim().length < 2))}
          onPress={registering ? register : login}
        />
      </ActionBar>
      <Modal visible={showPolicies} onRequestClose={() => setShowPolicies(false)} animationType="slide">
        <SafeAreaView style={[styles.fill, { backgroundColor: colors.paper }]}>
          <Screen>
            <T kind="title">{tr('rulesTitle')}</T>
            <PolicyText policies={policies} />
          </Screen>
          <ActionBar>
            <Button kind="primary" label={tr('close')} onPress={() => setShowPolicies(false)} />
          </ActionBar>
        </SafeAreaView>
      </Modal>
    </>
  );
}
