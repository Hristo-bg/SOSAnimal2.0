import type { ColumnDef } from '@tanstack/react-table';
import BadgeCheck from 'lucide-react/icons/badge-check';
import Building2 from 'lucide-react/icons/building-2';
import Search from 'lucide-react/icons/search';
import TriangleAlert from 'lucide-react/icons/triangle-alert';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { LIMITS, errorText, fill, formatBytes, isValidEik, oblastName, t } from '@sos/shared';
import { Failed, Skeleton, errorCode, useLoad } from '@sos/shared/src/web-ui';
import { api, useApp } from './app';
import { Field } from './auth';
import { Bars, RUST } from './charts';
import { DataTable } from './table';
import { Tabs, Tip } from './ui';

/** One pending state and one outcome toast for a page's actions. */
function useAction() {
  const { locale } = useApp();
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    try {
      const done = await action();
      if (done) toast.success(done);
    } catch (error) {
      toast.error(errorText(locale, errorCode(error)));
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

const Page = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="h-full overflow-auto">
    <section className="enter mx-auto max-w-6xl p-6">
      <h1 className="mb-4 text-2xl">{title}</h1>
      {children}
    </section>
  </div>
);

interface Org {
  id: string;
  name: string;
  eik: string;
  kind: 'ngo' | 'municipal_shelter' | 'vet_clinic';
  oblast: string;
  city: string;
  phone: string;
}
type OrgStatus = 'pending' | 'verified' | 'rejected' | 'suspended';

export function Organisations() {
  const { tr, locale } = useApp();
  const [status, setStatus] = useState<OrgStatus>('pending');
  const [search, setSearch] = useState('');
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const list = useLoad(() => api.request<{ items: Org[] }>(`/admin/orgs?status=${status}`), [status]);
  const action = useAction();
  const review = (id: string, decision: 'verified' | 'rejected' | 'suspended') =>
    action.run(async () => {
      await api.request(`/admin/orgs/${id}/review`, { method: 'POST', body: { decision, eikChecked: checked[id] === true } });
      list.reload();
      return tr('toastStatus');
    });

  const columns: ColumnDef<Org, unknown>[] = [
    {
      accessorKey: 'name',
      header: tr('colName'),
      cell: ({ row }) => (
        <span className="block min-w-48 break-words">
          <span className="font-medium">{row.original.name}</span>
          <span className="text-muted block">{tr(`kind_${row.original.kind}`)}</span>
        </span>
      )
    },
    {
      accessorKey: 'eik',
      header: tr('eik'),
      cell: ({ row }) => {
        // Arithmetic only. The register itself is checked by the administrator.
        const valid = isValidEik(row.original.eik);
        return (
          <Tip label={tr(valid ? 'eikValid' : 'eikInvalid')}>
            <span className={`tag mono ${valid ? 'tag-resolved' : 'tag-wounded'}`}>
              {valid ? <BadgeCheck size={14} aria-hidden /> : <TriangleAlert size={14} aria-hidden />}
              {row.original.eik}
            </span>
          </Tip>
        );
      }
    },
    {
      id: 'location',
      accessorFn: (org) => `${org.city} ${oblastName(org.oblast, locale)}`,
      header: tr('colRegion'),
      cell: ({ row }) => (
        <span>
          {row.original.city}, {oblastName(row.original.oblast, locale)}
          <span className="mono text-muted block">{row.original.phone}</span>
        </span>
      )
    },
    {
      id: 'actions',
      header: tr('colActions'),
      cell: ({ row: { original: org } }) => (
        <div className="w-72">
          {status !== 'verified' && (
            <label className="mb-2 flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={checked[org.id] ?? false} onChange={(e) => setChecked({ ...checked, [org.id]: e.target.checked })} />
              <span>{tr('eikChecked')}</span>
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {status !== 'verified' && (
              <button className="btn btn-primary btn-sm" disabled={action.busy || !checked[org.id]} onClick={() => review(org.id, 'verified')}>{tr('approve')}</button>
            )}
            {status === 'pending' && (
              <button className="link" disabled={action.busy} onClick={() => review(org.id, 'rejected')}>{tr('rejectOrg')}</button>
            )}
            {status === 'verified' && (
              <button className="btn btn-sm" disabled={action.busy} onClick={() => review(org.id, 'suspended')}>{tr('suspend')}</button>
            )}
          </div>
        </div>
      )
    }
  ];

  return (
    <Page title={tr('navApproval')}>
      <Tabs value={status} onChange={setStatus} options={(['pending', 'verified', 'rejected', 'suspended'] as const).map((s) => [s, tr(`org_${s}`)])}>
        <label className="relative mb-3 block max-w-sm">
          <Search size={16} aria-hidden className="text-muted absolute top-3 left-3" />
          <input className="field mt-0 pl-8" type="search" placeholder={tr('searchOrgs')} aria-label={tr('searchOrgs')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {list.error && <Failed locale={locale} code={list.error} retry={list.reload} />}
        {!list.data && !list.error && <Skeleton height={72} label={tr('loading')} />}
        {list.data && (
          <DataTable
            data={list.data.items}
            columns={columns}
            filter={search}
            empty={
              <div className="card flex max-w-2xl items-start gap-4">
                <Building2 size={32} aria-hidden className="text-brand-ink flex-none" />
                <div>
                  <h2 className="text-lg">{tr(search ? 'noResults' : 'orgEmptyTitle')}</h2>
                  {!search && <p className="text-muted mt-2">{tr('orgEmptyBody')}</p>}
                </div>
              </div>
            }
          />
        )}
      </Tabs>
    </Page>
  );
}

interface AuditRow {
  id: string;
  action: string;
  actorId: string | null;
  target: string | null;
  ip: string | null;
  createdAt: string;
}
type AuditPage = { items: AuditRow[]; nextCursor: string | null };

function AuditLog() {
  const { tr, locale } = useApp();
  const [more, setMore] = useState<AuditRow[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [search, setSearch] = useState('');
  const first = useLoad(() => api.request<AuditPage>('/admin/audit?limit=50'), []);
  const action = useAction();
  const next = cursor === undefined ? first.data?.nextCursor : cursor;
  const loadMore = () =>
    action.run(async () => {
      const page = await api.request<AuditPage>(`/admin/audit?limit=50&cursor=${next}`);
      setMore((rows) => [...rows, ...page.items]);
      setCursor(page.nextCursor);
    });
  const rows = useMemo(() => [...(first.data?.items ?? []), ...more], [first.data, more]);
  const text = (key: 'actorId' | 'target' | 'ip', header: string, short = true): ColumnDef<AuditRow, unknown> => ({
    accessorKey: key,
    header,
    cell: ({ row }) => <span className="mono text-muted">{short ? row.original[key]?.slice(0, 8) : row.original[key]}</span>
  });
  const columns: ColumnDef<AuditRow, unknown>[] = [
    { accessorKey: 'createdAt', header: tr('colTime'), cell: ({ row }) => <span className="mono whitespace-nowrap">{new Date(row.original.createdAt).toISOString().slice(0, 19).replace('T', ' ')}</span> },
    { accessorKey: 'action', header: tr('colAction'), cell: ({ row }) => <span className="mono">{row.original.action}</span> },
    text('actorId', tr('colActor')),
    text('target', tr('colTarget')),
    text('ip', 'IP', false)
  ];

  return (
    <>
      {first.error && <Failed locale={locale} code={first.error} retry={first.reload} />}
      {!first.data && !first.error && <Skeleton rows={8} height={40} label={tr('loading')} />}
      {first.data && (
        <>
          <input className="field mt-0 mb-3 max-w-sm" type="search" placeholder={tr('colAction')} aria-label={tr('colAction')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <DataTable data={rows} columns={columns} filter={search} empty={<p className="card">{tr('noAudit')}</p>} />
        </>
      )}
      {next && <button className="btn mt-3" disabled={action.busy} onClick={loadMore}>{tr('loadMore')}</button>}
    </>
  );
}

function PolicyPublisher() {
  const { tr, locale } = useApp();
  const current = useLoad(() => api.request<{ version: string }>('/public/policies'), []);
  const action = useAction();
  const publish = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async () => {
      await api.request('/admin/policies', { method: 'POST', body });
      // Publishing gates this account too; reloading returns to sign-in and the new rules.
      location.reload();
    });
  };
  return (
    <div className="card max-w-2xl">
      <p>
        {tr('policyVersion')} <span className="mono">{current.data?.version}</span>
      </p>
      <p className="banner mt-3">{tr('publishWarn')}</p>
      <form onSubmit={publish}>
        <Field label={tr('policyVersion')} name="version" />
        <label className="label mt-3">
          {t(locale, 'summaryBg')}
          <textarea className="field" name="summaryBg" rows={5} required minLength={10} />
        </label>
        <label className="label mt-3">
          {t(locale, 'summaryEn')}
          <textarea className="field" name="summaryEn" rows={5} required minLength={10} />
        </label>
        <button className="btn btn-primary mt-4" disabled={action.busy}>{tr('publish')}</button>
      </form>
    </div>
  );
}

export function Logs() {
  const { tr } = useApp();
  const [tab, setTab] = useState<'audit' | 'policy'>('audit');
  return (
    <Page title={tr('navLogs')}>
      <Tabs value={tab} onChange={setTab} options={[['audit', tr('navAudit')], ['policy', tr('navPolicies')]]}>
        {tab === 'audit' ? <AuditLog /> : <PolicyPublisher />}
      </Tabs>
    </Page>
  );
}

interface AiSettings {
  dailyBudgetUsd: number;
  dailyCallLimit: number;
  spentTodayUsd: number;
  callsToday: number;
}

function Meter({ label, used, limit, format }: { label: string; used: number; limit: number; format: (n: number) => string }) {
  const { tr } = useApp();
  const ratio = limit > 0 ? Math.min(used / limit, 1) : 1;
  return (
    <div className="card">
      <p className="text-muted text-sm">{label}</p>
      <p className="mt-1">
        <span className="mono text-2xl">{format(used)}</span> <span className="text-muted">{tr('spendOf')} {format(limit)}</span>
      </p>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} className="bg-stone mt-3 h-3 overflow-hidden rounded-[2px]">
        <div className={`h-3 ${ratio >= 0.8 ? 'bg-distressed' : 'bg-brand'}`} style={{ width: `${ratio * 100}%` }} />
      </div>
      <p className="text-muted mt-2 flex justify-between text-sm">
        <span>
          {tr('budgetUsed')} <span className="mono">{Math.round(ratio * 100)}%</span>
        </span>
        <span>
          {tr('budgetLeft')} <span className="mono">{format(Math.max(0, limit - used))}</span>
        </span>
      </p>
    </div>
  );
}

export function Spending() {
  const { tr, locale, version } = useApp();
  const settings = useLoad(() => api.request<AiSettings>('/admin/ai-settings'), []);
  const daily = useLoad(() => api.request<{ items: { day: string; signals: number; scans: number }[] }>('/admin/stats/daily'), [version]);
  const action = useAction();
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      await api.request('/admin/ai-settings', { method: 'PUT', body: { dailyBudgetUsd: Number(form.get('budget')), dailyCallLimit: Number(form.get('calls')) } });
      settings.reload();
      return tr('toastStatus');
    });
  };
  const d = settings.data;
  const ratio = d ? Math.max(d.dailyBudgetUsd ? d.spentTodayUsd / d.dailyBudgetUsd : 1, d.dailyCallLimit ? d.callsToday / d.dailyCallLimit : 1) : 0;
  const week = daily.data?.items.map((r) => ({ ...r, label: `${r.day.slice(8)}.${r.day.slice(5, 7)}` })) ?? [];
  const guardrails: [string, string][] = [
    [tr('limUpload'), formatBytes(LIMITS.maxUploadBytes)],
    [tr('limPhotos'), String(LIMITS.maxPhotos)],
    [tr('limScans'), String(LIMITS.dailyScansPerUser)],
    [tr('limSignals'), String(LIMITS.dailySignalsPerUser)],
    [tr('limDuplicate'), fill('{m} m · {t} min', { m: LIMITS.duplicateRadiusMeters, t: LIMITS.duplicateWindowMinutes })]
  ];

  return (
    <Page title={tr('navLimits')}>
      {settings.error && <Failed locale={locale} code={settings.error} retry={settings.reload} />}
      {!d && !settings.error && <Skeleton rows={2} height={128} label={tr('loading')} />}
      {d && (
        <>
          {ratio >= 0.8 && (
            <p className="banner mb-4" role="alert">{tr(ratio >= 1 ? 'atLimit' : 'nearLimit')}</p>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Meter label={tr('spentToday')} used={d.spentTodayUsd} limit={d.dailyBudgetUsd} format={(n) => `$${n.toFixed(2)}`} />
            <Meter label={tr('callsToday')} used={d.callsToday} limit={d.dailyCallLimit} format={String} />
          </div>
        </>
      )}

      <div className="mt-4 grid grid-cols-2 gap-4">
        {(
          [
            ['chartSignals', 'signals', RUST],
            ['chartScans', 'scans', undefined]
          ] as const
        ).map(([title, key, colour]) => (
          <div key={key} className="card">
            <h2 className="mb-3 text-lg">{tr(title)}</h2>
            {daily.error ? (
              <Failed locale={locale} code={daily.error} retry={daily.reload} />
            ) : !daily.data ? (
              <Skeleton rows={1} height={224} label={tr('loading')} />
            ) : (
              <Bars data={week} x="label" y={key} name={tr(title)} colour={colour} />
            )}
          </div>
        ))}
      </div>

      {d && (
        <form onSubmit={save} className="card mt-4 flex flex-wrap items-end gap-3">
          <label className="label w-48">
            {tr('dailyBudget')}
            <input className="field mono" name="budget" type="number" min="0" max="1000" step="0.01" defaultValue={d.dailyBudgetUsd} />
          </label>
          <label className="label w-56">
            {tr('dailyCalls')}
            <input className="field mono" name="calls" type="number" min="0" max="100000" step="1" defaultValue={d.dailyCallLimit} />
          </label>
          <button className="btn btn-primary" disabled={action.busy}>{tr('save')}</button>
        </form>
      )}

      <h2 className="mt-8 mb-3 text-lg">{tr('configuredLimits')}</h2>
      <div className="card p-0">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{tr('colLimit')}</th>
              <th scope="col">{tr('colValue')}</th>
            </tr>
          </thead>
          <tbody>
            {guardrails.map(([name, value]) => (
              <tr key={name}>
                <td>{name}</td>
                <td className="mono">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted mt-3 text-sm">{tr('noRateTelemetry')}</p>
    </Page>
  );
}

export function Team() {
  const { tr } = useApp();
  const action = useAction();
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email'));
    void action.run(async () => {
      await api.request('/org/members', { method: 'POST', body: { email } });
      form.reset();
      return tr('memberAdded');
    });
  };
  return (
    <Page title={tr('navTeam')}>
      <form onSubmit={add} className="card max-w-md">
        <Field label={tr('addMember')} name="email" type="email" />
        <button className="btn btn-primary mt-4" disabled={action.busy}>{tr('addMember')}</button>
      </form>
    </Page>
  );
}

export function Account() {
  const { tr, me } = useApp();
  const [secret, setSecret] = useState('');
  const [on, setOn] = useState(me.totpEnabled);
  const action = useAction();
  const enable = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code'));
    void action.run(async () => {
      await api.request('/auth/2fa/enable', { method: 'POST', body: { code } });
      setOn(true);
      setSecret('');
      return tr('twoFactorOn');
    });
  };
  return (
    <Page title={tr('navAccount')}>
      <div className="card max-w-xl">
        <p className="font-medium">{me.displayName}</p>
        <p className="mono text-muted">{me.email}</p>
      </div>
      <div className="card mt-4 max-w-xl">
        <h2 className="text-lg">{tr('twoFactor')}</h2>
        {on ? (
          <p className="mt-2">{tr('twoFactorOn')}</p>
        ) : secret ? (
          <form onSubmit={enable}>
            <p className="mt-2">{tr('twoFactorSecret')}</p>
            <p className="mono bg-stone mt-2 rounded-[8px] p-3 break-all select-all">{secret}</p>
            <Field label={tr('totpCode')} name="code" />
            <button className="btn btn-primary mt-4" disabled={action.busy}>{tr('save')}</button>
          </form>
        ) : (
          <button
            className="btn mt-3"
            disabled={action.busy}
            onClick={() => action.run(async () => setSecret((await api.request<{ secret: string }>('/auth/2fa/setup', { method: 'POST', body: {} })).secret))}
          >
            {tr('twoFactorSetup')}
          </button>
        )}
      </div>
    </Page>
  );
}
