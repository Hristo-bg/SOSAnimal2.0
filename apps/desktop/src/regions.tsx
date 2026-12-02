import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { OBLASTS, oblastName } from '@sos/shared';
import { Failed, Skeleton, useLoad } from '@sos/shared/src/web-ui';
import { api, useApp } from './app';
import { Bars } from './charts';
import { SignalMap } from './map';
import type { Page } from './queue';
import { DataTable } from './table';

interface Row {
  code: string;
  name: string;
  pending: number;
  organisations: number;
}

export function Regions({ onOpen, onOpenSignal }: { onOpen: (oblast: string) => void; onOpenSignal: (id: string) => void }) {
  const { tr, locale, version } = useApp();
  const data = useLoad(
    () => Promise.all([api.request<Page>('/signals?status=PENDING&limit=100'), api.request<{ items: { oblast: string }[] }>('/public/orgs')]),
    [version]
  );
  const [focus, setFocus] = useState<{ lat: number; lng: number; zoom: number }>();
  const items = useMemo(() => data.data?.[0].items ?? [], [data.data]);

  const rows: Row[] = OBLASTS.map((o) => ({
    code: o.code,
    name: o[locale],
    pending: items.filter((s) => s.oblast === o.code).length,
    organisations: data.data?.[1].items.filter((org) => org.oblast === o.code).length ?? 0
  }));
  const busiest = rows.filter((r) => r.pending > 0).sort((a, b) => b.pending - a.pending).slice(0, 8);

  const columns: ColumnDef<Row, unknown>[] = [
    {
      accessorKey: 'name',
      header: tr('colOblast'),
      sortingFn: (a, b) => a.original.name.localeCompare(b.original.name, locale),
      cell: ({ row }) => {
        const o = OBLASTS.find((x) => x.code === row.original.code)!;
        return (
          <button className="link" onClick={() => onOpen(o.code)} onMouseEnter={() => setFocus({ lat: o.lat, lng: o.lng, zoom: 8.5 })}>
            {row.original.name}
          </button>
        );
      }
    },
    { accessorKey: 'pending', header: tr('colPending'), cell: ({ row }) => <span className={`mono ${row.original.pending ? 'text-wounded font-medium' : 'text-muted'}`}>{row.original.pending}</span> },
    { accessorKey: 'organisations', header: tr('colVerifiedOrgs'), cell: ({ row }) => <span className="mono">{row.original.organisations}</span> }
  ];

  return (
    <div className="h-full overflow-y-auto">
      <section className="enter grid gap-4 p-6">
        <div>
          <h1 className="text-2xl">{tr('navRegions')}</h1>
          <p className="text-muted mt-1 text-sm">
            {tr('regionsHint')}
            {data.data?.[0].nextCursor ? ` ${tr('onlyFirst')}` : ''}
          </p>
        </div>
        {data.error && <Failed locale={locale} code={data.error} retry={data.reload} />}
        <SignalMap className="h-96" items={items} focus={focus} onSelect={onOpenSignal} />
        {!data.data && !data.error && <Skeleton rows={6} height={40} label={tr('loading')} />}
        {data.data && (
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <div className="card">
              <h2 className="mb-3 text-lg">{tr('chartByOblast')}</h2>
              {busiest.length ? (
                <Bars horizontal data={busiest.map((r) => ({ name: oblastName(r.code, locale), pending: r.pending }))} x="name" y="pending" name={tr('colPending')} colour="#C0382A" height={Math.max(128, busiest.length * 48)} />
              ) : (
                <p className="text-muted">{tr('emptyQueue')}</p>
              )}
            </div>
            <DataTable data={rows} columns={columns} initialSort={[{ id: 'pending', desc: true }]} empty={null} />
          </div>
        )}
      </section>
    </div>
  );
}
