import { Command } from 'cmdk';
import { useState } from 'react';
import { OBLASTS, REPORT_CONDITIONS, fill, oblastName, type ReportCondition, type SignalSummary } from '@sos/shared';
import { useLoad } from '@sos/shared/src/web-ui';
import { api, useApp } from './app';
import { Modal } from './ui';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function CommandPalette({
  open,
  onClose,
  actions
}: {
  open: boolean;
  onClose: () => void;
  actions: {
    openSignal: (id: string) => void;
    openOblast: (code: string) => void;
    filterCondition: (condition: ReportCondition | '') => void;
    toggleTheme: () => void;
    toggleLanguage: () => void;
  };
}) {
  return (
    <Modal open={open} onClose={onClose} title="Ctrl + K" className="w-[640px] self-start">
      {open && <Content onClose={onClose} actions={actions} />}
    </Modal>
  );
}

function Content({ onClose, actions }: { onClose: () => void; actions: Parameters<typeof CommandPalette>[0]['actions'] }) {
  const { tr, locale } = useApp();
  const [search, setSearch] = useState('');
  // The newest signals this account may see; row level security decides which.
  const signals = useLoad(() => api.request<{ items: SignalSummary[] }>('/signals?limit=100'), []);
  const run = (action: () => void) => () => {
    action();
    onClose();
  };
  const typedId = search.trim();

  return (
    <Command label={tr('commands')} className="flex min-h-0 flex-col">
      <Command.Input autoFocus value={search} onValueChange={setSearch} placeholder={tr('commandHint')} className="border-line w-full border-b bg-transparent px-4 py-4 outline-none" />
      <Command.List className="max-h-[50vh] overflow-y-auto p-2">
        <Command.Empty className="text-muted p-4">{tr('noResults')}</Command.Empty>
        <Command.Group heading={tr('groupActions')}>
          {UUID.test(typedId) && (
            <Command.Item className="menu-item" value={`open ${typedId}`} onSelect={run(() => actions.openSignal(typedId.toLowerCase()))}>
              {tr('openById')} <span className="mono">{typedId.slice(0, 8)}</span>
            </Command.Item>
          )}
          {REPORT_CONDITIONS.map((c) => (
            <Command.Item key={c} className="menu-item" value={`${tr(`condition_${c}`)} ${c} filter`} onSelect={run(() => actions.filterCondition(c))}>
              {fill(tr('filterTo'), { c: tr(`condition_${c}`) })}
              <span className={`h-2 w-2 rounded-[2px] ${c === 'wounded' ? 'bg-wounded' : c === 'distressed' ? 'bg-distressed' : 'bg-dead'}`} />
            </Command.Item>
          ))}
          <Command.Item className="menu-item" value={`${tr('allConditions')} all`} onSelect={run(() => actions.filterCondition(''))}>
            {tr('allConditions')}
          </Command.Item>
          <Command.Item className="menu-item" value={`${tr('toggleTheme')} theme тема`} onSelect={run(actions.toggleTheme)}>
            {tr('toggleTheme')}
          </Command.Item>
          <Command.Item className="menu-item" value={`${tr('toggleLanguage')} language език`} onSelect={run(actions.toggleLanguage)}>
            {tr('toggleLanguage')}
          </Command.Item>
        </Command.Group>
        <Command.Group heading={tr('groupSignals')}>
          {signals.data?.items.map((s) => (
            <Command.Item key={s.id} className="menu-item" value={`${s.id} ${s.city} ${s.species} ${oblastName(s.oblast, locale)}`} onSelect={run(() => actions.openSignal(s.id))}>
              <span className="truncate">
                {tr(`condition_${s.condition}`)} · {s.city || oblastName(s.oblast, locale)}
              </span>
              <span className="mono text-muted">{s.id.slice(0, 8)}</span>
            </Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading={tr('groupOblasts')}>
          {OBLASTS.map((o) => (
            <Command.Item key={o.code} className="menu-item" value={`${o.bg} ${o.en} ${o.code}`} onSelect={run(() => actions.openOblast(o.code))}>
              {o[locale]}
              <span className="mono text-muted">{o.code}</span>
            </Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command>
  );
}
