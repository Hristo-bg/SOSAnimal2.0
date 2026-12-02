import RotateCw from 'lucide-react/icons/rotate-cw';
import Search from 'lucide-react/icons/search';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OBLASTS, REPORT_CONDITIONS, SIGNAL_STATUSES, distanceKm, fill, oblastName, relativeTime, type ReportCondition, type SignalSummary } from '@sos/shared';
import { ConditionTag, Failed, Skeleton, StatusTag, useLoad } from '@sos/shared/src/web-ui';
import { api, useApp } from './app';
import { Detail, Urgency, when } from './detail';
import { SignalMap } from './map';
import { Scroll, Select } from './ui';
import { Photo } from './viewer';

export type Page = { items: SignalSummary[]; nextCursor: string | null };
const OWN = ['CLAIMED', 'EN_ROUTE', 'RESOLVED'] as const;
const ALL = 'all';
type Sort = 'newest' | 'urgency' | 'distance';

const place = (s: SignalSummary, locale: 'bg' | 'en') => [s.city, oblastName(s.oblast, locale)].filter(Boolean).join(', ');

/** Four numbers an operator checks before anything else. Counts above 100 show as "100+". */
function Summary() {
  const { tr, me, version } = useApp();
  const counts = useLoad(async () => {
    const page = (query: string) => api.request<Page>(`/signals?limit=100&${query}`);
    const [pending, claimed, enRoute, budget] = await Promise.all([
      page('status=PENDING'),
      page('status=CLAIMED'),
      page('status=EN_ROUTE'),
      me.role === 'super_admin' ? api.request<{ dailyBudgetUsd: number; spentTodayUsd: number }>('/admin/ai-settings') : null
    ]);
    const plus = (n: number, more: boolean) => `${n}${more ? '+' : ''}`;
    return {
      open: plus(pending.items.length, Boolean(pending.nextCursor)),
      claimed: plus(claimed.items.length + enRoute.items.length, Boolean(claimed.nextCursor || enRoute.nextCursor)),
      critical: plus(pending.items.filter((s) => s.urgency >= 4).length, Boolean(pending.nextCursor)),
      budget: budget ? `$${Math.max(0, budget.dailyBudgetUsd - budget.spentTodayUsd).toFixed(2)}` : null
    };
  }, [version]);
  const d = counts.data;
  const cards = [
    [tr('kpiOpen'), d?.open, 'text-ink'],
    [tr(me.organization ? 'kpiMine' : 'kpiAllClaimed'), d?.claimed, 'text-brand-ink'],
    [tr('kpiCritical'), d?.critical, d && d.critical !== '0' ? 'text-wounded' : 'text-ink'],
    [tr('kpiBudget'), d ? (d.budget ?? '—') : undefined, 'text-ink', me.role !== 'super_admin' ? tr('adminOnly') : '']
  ] as const;
  return (
    <div className="border-line grid grid-cols-4 gap-3 border-b p-3">
      {cards.map(([label, value, tone, hint]) => (
        <div key={label} className="card flex items-center justify-between gap-3 px-4 py-2">
          <p className="text-muted min-w-0 text-sm leading-tight">
            {label}
            {hint && <span className="block text-xs">{hint}</span>}
          </p>
          {value === undefined ? <span className="skeleton h-8 w-12" /> : <p className={`mono text-2xl ${tone}`}>{value}</p>}
        </div>
      ))}
    </div>
  );
}

function Row({ signal, selected, from, onSelect }: { signal: SignalSummary; selected: boolean; from: { lat: number; lng: number }; onSelect: () => void }) {
  const { tr, locale } = useApp();
  const element = useRef<HTMLButtonElement>(null);
  // Keeps the keyboard selection in view.
  useEffect(() => {
    if (selected) element.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <button ref={element} className="row" aria-current={selected} onClick={onSelect}>
      {signal.thumbId ? (
        <Photo signalId={signal.id} photoId={signal.thumbId} alt={signal.species} className="h-20 w-20 flex-none rounded-[8px] object-cover" />
      ) : (
        <span className="bg-stone h-20 w-20 flex-none rounded-[8px]" />
      )}
      <span className="grid min-w-0 flex-1 content-between gap-1">
        <span className="flex items-center justify-between gap-2">
          <ConditionTag locale={locale} condition={signal.condition} />
          <StatusTag locale={locale} status={signal.status} />
        </span>
        <span className="truncate text-sm font-medium">{place(signal, locale)}</span>
        <span className="flex items-center justify-between gap-2">
          <Urgency value={signal.urgency} label={tr('urgency')} />
          <span className="tag mono">
            {Math.round(distanceKm(from, signal))} {tr('km')}
          </span>
        </span>
        <span className="text-muted truncate text-xs">
          <span className="mono" title={when(signal.createdAt, locale)}>
            {relativeTime(signal.createdAt, locale)}
          </span>
          {signal.species && <> · {signal.species}</>}
        </span>
      </span>
    </button>
  );
}

export interface QueueFilters {
  oblast: string;
  setOblast: (code: string) => void;
  condition: ReportCondition | '';
  setCondition: (c: ReportCondition | '') => void;
  selected: string | null;
  setSelected: (id: string | null) => void;
}

export function Workspace({ mode, filters, goToQueue }: { mode: 'live' | 'mine'; filters: QueueFilters; goToQueue: () => void }) {
  const { tr, locale, me, version, bump, live } = useApp();
  const { oblast, setOblast, condition, setCondition, selected, setSelected } = filters;
  const [status, setStatus] = useState('');
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const [base, setBase] = useState(() => localStorage.getItem('distanceBase') ?? 'BG-22');
  const [, setMinute] = useState(0);

  useEffect(() => {
    // Keeps "5 min ago" honest while nothing else changes.
    const timer = setInterval(() => setMinute((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  const list = useLoad(async () => {
    const query = (extra: Record<string, string>) => `/signals?${new URLSearchParams({ ...extra, ...(oblast && { oblast }), ...(condition && { condition }) })}`;
    if (mode === 'mine') {
      // Row level security limits these statuses to this organisation's own cases.
      const wanted = status ? OWN.filter((s) => s === status) : OWN;
      const results = await Promise.all(wanted.map((s) => api.request<Page>(query({ limit: '100', status: s }))));
      const items = results.flatMap((r) => r.items).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items, nextCursor: results.some((r) => r.nextCursor) ? 'more' : null };
    }
    const items: SignalSummary[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < pages; i++) {
      const page: Page = await api.request<Page>(query({ limit: '30', ...(status && { status }), ...(cursor && { cursor }) }));
      items.push(...page.items);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    return { items, nextCursor: cursor };
  }, [mode, status, oblast, condition, pages, version]);

  const from = OBLASTS.find((o) => o.code === base) ?? OBLASTS[21]!;
  // Search and sort work on what is loaded; the filters above are applied by the server.
  const items = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const found = (list.data?.items ?? []).filter((s) => !needle || `${s.id} ${s.city} ${s.species} ${oblastName(s.oblast, locale)}`.toLowerCase().includes(needle));
    if (sort === 'urgency') return [...found].sort((a, b) => b.urgency - a.urgency);
    if (sort === 'distance') return [...found].sort((a, b) => distanceKm(from, a) - distanceKm(from, b));
    return found;
  }, [list.data, search, sort, from, locale]);
  const select = useCallback((id: string) => setSelected(id), [setSelected]);

  // J / K and the arrow keys walk the queue, unless the focus is in a control that uses them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step || e.ctrlKey || e.metaKey || e.altKey || !items.length) return;
      if ((e.target as HTMLElement).closest('input, textarea, select, [role="listbox"], [role="dialog"], [role="menu"], [role="tablist"], .maplibregl-map, [role="combobox"]')) return;
      e.preventDefault();
      const at = items.findIndex((s) => s.id === selected);
      setSelected(items[at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + step))]!.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selected, setSelected]);

  const statuses = mode === 'mine' ? OWN : SIGNAL_STATUSES;
  const filtered = Boolean(oblast || status || condition || search);

  return (
    <div className="flex h-full flex-col">
      {mode === 'live' && <Summary />}
      <div className="grid min-h-0 flex-1 grid-cols-[400px_minmax(0,1fr)]">
        <section className="border-line flex min-h-0 flex-col border-r">
          <header className="border-line grid gap-2 border-b p-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl">{tr(mode === 'mine' ? 'navOrgCases' : 'navLive')}</h1>
              <span className="tag" role="status">
                <span className={`h-2 w-2 rounded-[2px] ${live ? 'bg-resolved' : 'bg-muted'}`} aria-hidden />
                {tr(live ? 'live' : 'offline')}
              </span>
            </div>
            {me.organization && me.organization.status !== 'verified' && <p className="banner text-sm">{tr('orgPending')}</p>}
            <label className="relative block">
              <Search size={16} aria-hidden className="text-muted absolute top-3 left-3" />
              <input className="field mt-0 pl-8" type="search" placeholder={tr('searchSignals')} aria-label={tr('searchSignals')} value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <Select label={tr('allStatuses')} value={status || ALL} onChange={(v) => setStatus(v === ALL ? '' : v)} options={[[ALL, tr('allStatuses')], ...statuses.map((s): [string, string] => [s, tr(`status_${s}`)])]} />
              <Select label={tr('allOblasts')} value={oblast || ALL} onChange={(v) => setOblast(v === ALL ? '' : v)} options={[[ALL, tr('allOblasts')], ...OBLASTS.map((o): [string, string] => [o.code, o[locale]])]} />
              <Select
                label={tr('allConditions')}
                value={condition || ALL}
                onChange={(v) => setCondition(v === ALL ? '' : (v as ReportCondition))}
                options={[[ALL, tr('condition')], ...REPORT_CONDITIONS.map((c): [string, string] => [c, tr(`condition_${c}`)])]}
              />
              <Select
                label={tr('sortBy')}
                value={sort}
                onChange={(v) => setSort(v as Sort)}
                options={[
                  ['newest', tr('sortNewest')],
                  ['urgency', tr('sortUrgency')],
                  ['distance', tr('sortDistance')]
                ]}
              />
            </div>
            <div className="text-muted flex items-center gap-2 text-sm">
              <span className="whitespace-nowrap">{tr('distanceFrom')}</span>
              <Select
                className="flex-1"
                label={tr('distanceFrom')}
                value={base}
                onChange={(v) => {
                  localStorage.setItem('distanceBase', v);
                  setBase(v);
                }}
                options={OBLASTS.map((o): [string, string] => [o.code, o[locale]])}
              />
            </div>
          </header>

          <Scroll className="min-h-0 flex-1">
            <div className="grid gap-2 p-3">
              {list.error && <Failed locale={locale} code={list.error} retry={list.reload} />}
              {!list.data && !list.error && <Skeleton rows={4} height={104} label={tr('loading')} />}
              {list.data && items.length === 0 && (
                <div className="card grid justify-items-start gap-3">
                  <p className="font-medium">
                    {mode === 'mine' ? tr('noOrgCases') : oblast ? fill(tr('emptyOblast'), { o: oblastName(oblast, locale) }) : tr('emptyQueue')}
                  </p>
                  {mode === 'mine' ? (
                    <button className="btn" onClick={goToQueue}>{tr('goToQueue')}</button>
                  ) : filtered ? (
                    <button
                      className="btn"
                      onClick={() => {
                        setOblast('');
                        setStatus('');
                        setCondition('');
                        setSearch('');
                      }}
                    >
                      {tr('showAll')}
                    </button>
                  ) : (
                    <button className="btn" onClick={bump}>
                      <RotateCw size={16} aria-hidden />
                      {tr('refresh')}
                    </button>
                  )}
                </div>
              )}
              {items.map((s) => (
                <Row key={s.id} signal={s} from={from} selected={selected === s.id} onSelect={() => select(s.id)} />
              ))}
              {mode === 'mine' && list.data?.nextCursor && <p className="text-muted text-sm">{tr('onlyFirst')}</p>}
              {mode === 'live' && list.data?.nextCursor && (
                <button className="btn w-full" disabled={list.loading} onClick={() => setPages(pages + 1)}>{tr('loadMore')}</button>
              )}
              {items.length > 1 && <p className="text-muted text-xs">{tr('keyboardHint')}</p>}
            </div>
          </Scroll>
        </section>

        <section className="min-h-0 overflow-y-auto">
          {selected ? (
            <>
              <div className="px-6 pt-3">
                <button className="link text-sm" onClick={() => setSelected(null)}>{tr('close')}</button>
              </div>
              <Detail key={selected} id={selected} />
            </>
          ) : (
            <div className="flex h-full flex-col gap-3 p-3">
              <p className="text-muted">{tr('selectSignal')}</p>
              <SignalMap className="min-h-0 flex-1" items={items} onSelect={select} />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
