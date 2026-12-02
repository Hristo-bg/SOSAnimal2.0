import ChevronDown from 'lucide-react/icons/chevron-down';
import { useState, type FormEvent } from 'react';
import { OBLASTS, ORG_KINDS, errorText, t, type Locale, type Me, type Tokens } from '@sos/shared';
import { BrandMark, Failed, Skeleton, errorCode, useLoad } from '@sos/shared/src/web-ui';
import { api } from './app';
import { Modal, Select } from './ui';

const values = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
};

export function Field({ label, name, type = 'text', required = true }: { label: string; name: string; type?: string; required?: boolean }) {
  return (
    <label className="label mt-3">
      {label}
      <input className="field" name={name} type={type} required={required} />
    </label>
  );
}

declare const __DEV_ADMIN_PASSWORD__: string;

/** Compiled out of production builds along with this whole branch. */
function DevFill() {
  const fillIn = () => {
    const form = document.querySelector<HTMLFormElement>('#sign-in')!;
    (form.elements.namedItem('email') as HTMLInputElement).value = 'admin@sos-animal.bg';
    (form.elements.namedItem('password') as HTMLInputElement).value = __DEV_ADMIN_PASSWORD__ || 'SosAdmin!2026#BG';
    form.requestSubmit();
  };
  return (
    <button type="button" className="btn btn-sm text-muted" onClick={fillIn}>
      Dev Quick Fill: Admin
    </button>
  );
}

export function SignIn({ locale, onSignedIn }: { locale: Locale; onSignedIn: (me: Me) => void }) {
  const [rules, setRules] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const policies = useLoad(() => api.request<{ version: string }>('/public/policies'), []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'totp_required') setNeedsCode(true);
      setMessage(errorText(locale, code));
    } finally {
      setBusy(false);
    }
  }

  const login = (event: FormEvent<HTMLFormElement>) => {
    const form = values(event);
    void run(async () => {
      const body = { email: form.email, password: form.password, ...(form.totp ? { totp: form.totp } : {}) };
      const session = await api.request<Tokens & { user: Me }>('/auth/login', { method: 'POST', body });
      api.setTokens(session);
      onSignedIn(session.user);
    });
  };

  const register = (event: FormEvent<HTMLFormElement>) => {
    const f = values(event);
    void run(async () => {
      await api.request('/auth/register', {
        method: 'POST',
        body: {
          email: f.email,
          password: f.password,
          displayName: f.displayName,
          locale,
          acceptPolicies: f.accept === 'on',
          policyVersion: policies.data?.version ?? '',
          organization: { name: f.orgName, eik: f.eik, kind: f.kind, oblast: f.oblast, city: f.city, phone: f.phone }
        }
      });
      setRegistering(false);
      setMessage(t(locale, 'checkEmail'));
    });
  };

  return (
    <main className="grid h-screen grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section className="bg-stone border-line flex flex-col border-r p-12">
        <p className="flex items-center gap-2 font-medium">
          <BrandMark />
          {t(locale, 'appName')} <span className="text-muted">{t(locale, 'brandSub')}</span>
        </p>
        <h1 className="mt-16 max-w-md text-3xl">{t(locale, 'signInLead')}</h1>
        <p className="text-muted mt-4 max-w-md">{t(locale, 'citizenOnDesktop')}</p>
        <p className="banner mt-auto max-w-md text-sm">{t(locale, 'emergency')}</p>
      </section>

      <section className="overflow-y-auto p-12">
        <div className="enter max-w-md" key={String(registering)}>
          <h2 className="text-2xl">{t(locale, registering ? 'registerOrg' : 'login')}</h2>
          {policies.error && (
            <div className="mt-4">
              <Failed locale={locale} code={policies.error} retry={policies.reload} />
            </div>
          )}
          {registering ? (
            <form onSubmit={register}>
              <Field label={t(locale, 'displayName')} name="displayName" />
              <Field label={t(locale, 'email')} name="email" type="email" />
              <Field label={t(locale, 'password')} name="password" type="password" />
              <Field label={t(locale, 'orgName')} name="orgName" />
              <Field label={t(locale, 'eik')} name="eik" />
              <div className="label mt-3">
                <span>{t(locale, 'orgKind')}</span>
                <Select className="mt-1 w-full" name="kind" label={t(locale, 'orgKind')} defaultValue="ngo" options={ORG_KINDS.map((kind) => [kind, t(locale, `kind_${kind}`)])} />
              </div>
              <div className="label mt-3">
                <span>{t(locale, 'oblast')}</span>
                <Select className="mt-1 w-full" name="oblast" label={t(locale, 'oblast')} defaultValue="BG-22" options={OBLASTS.map((o) => [o.code, o[locale]])} />
              </div>
              <Field label={t(locale, 'city')} name="city" />
              <Field label={t(locale, 'phone')} name="phone" type="tel" />
              <label className="mt-4 flex gap-2 text-sm">
                <input type="checkbox" name="accept" required />
                <span>
                  {t(locale, 'acceptPolicies')} <span className="mono">v{policies.data?.version}</span>
                </span>
              </label>
              <button className="btn btn-primary btn-lg mt-6 w-full" disabled={busy || !policies.data}>{t(locale, 'register')}</button>
            </form>
          ) : (
            <form id="sign-in" onSubmit={login}>
              <Field label={t(locale, 'email')} name="email" type="email" />
              <Field label={t(locale, 'password')} name="password" type="password" />
              {needsCode && <Field label={t(locale, 'totpCode')} name="totp" />}
              <button className="btn btn-primary btn-lg mt-6 w-full" disabled={busy}>{t(locale, 'login')}</button>
            </form>
          )}
          {message && <p role="status" className="banner mt-4">{message}</p>}
          <footer className="border-line mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-4">
            <button className="link" onClick={() => setRegistering(!registering)}>
              {t(locale, registering ? 'login' : 'registerOrg')}
            </button>
            <button className="link" onClick={() => setRules(true)}>
              {t(locale, 'rulesTitle')}
            </button>
            {import.meta.env.DEV && !registering && <DevFill />}
          </footer>
        </div>
      </section>
      {rules && <PolicyGate locale={locale} onCancel={() => setRules(false)} />}
    </main>
  );
}

interface Policies {
  version: string;
  rules: Record<Locale, string[]>;
  documents: Record<Locale, { id: string; title: string; sections: { heading: string; body: string }[] }[]>;
}

/** With `onAccepted` it blocks the app until the current rules are accepted; without, it only shows them. */
export function PolicyGate({ locale, onAccepted, onCancel }: { locale: Locale; onAccepted?: (me: Me) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const policies = useLoad(() => api.request<Policies>('/public/policies'), []);

  async function accept() {
    setBusy(true);
    try {
      onAccepted!(await api.request<Me>('/auth/accept-policy', { method: 'POST', body: { version: policies.data!.version } }));
    } catch (e) {
      setError(errorText(locale, errorCode(e)));
      setBusy(false);
      policies.reload();
    }
  }

  return (
    // Locked while it gates: neither Escape nor an outside click dismisses it.
    <Modal open locked={Boolean(onAccepted)} onClose={onCancel} title={t(locale, 'rulesTitle')}>
      <header className="border-line border-b p-6">
        <h1 className="text-2xl">{t(locale, 'rulesTitle')}</h1>
        {onAccepted && <p className="text-muted mt-2">{t(locale, 'rulesIntro')}</p>}
        {policies.data && <p className="mono text-muted mt-2">v{policies.data.version}</p>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {policies.error && <Failed locale={locale} code={policies.error} retry={policies.reload} />}
        {!policies.data && !policies.error && <Skeleton rows={5} height={40} label={t(locale, 'loading')} />}
        {policies.data && (
          <>
            <ol>
              {policies.data.rules[locale].map((rule, i) => (
                <li key={rule} className="border-line flex gap-4 border-b py-3">
                  <span className="mono text-muted">0{i + 1}</span>
                  <span>{rule}</span>
                </li>
              ))}
            </ol>
            <h2 className="mt-6 text-lg">{t(locale, 'readFull')}</h2>
            {policies.data.documents[locale].map((document) => (
              <details key={document.id} className="border-line group border-b">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-3">
                  {document.title}
                  <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
                </summary>
                {document.sections.map((s) => (
                  <div key={s.heading} className="pb-3">
                    <h3 className="text-sm">{s.heading}</h3>
                    <p className="text-muted text-sm">{s.body}</p>
                  </div>
                ))}
              </details>
            ))}
          </>
        )}
      </div>
      <footer className="border-line flex flex-wrap items-center gap-4 border-t p-6">
        {onAccepted ? (
          <>
            <button className="btn btn-primary btn-lg" disabled={busy || !policies.data} onClick={accept}>{t(locale, 'confirmAccept')}</button>
            <button className="link" onClick={onCancel}>{t(locale, 'logout')}</button>
          </>
        ) : (
          <button className="btn" onClick={onCancel}>{t(locale, 'close')}</button>
        )}
        <p role="alert" className="text-sm">{error}</p>
      </footer>
    </Modal>
  );
}
