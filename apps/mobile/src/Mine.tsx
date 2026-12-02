import Camera from 'lucide-react-native/icons/camera';
import CloudUpload from 'lucide-react-native/icons/cloud-upload';
import WifiOff from 'lucide-react-native/icons/wifi-off';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { errorText, formatCoords, oblastName, relativeTime, type SignalDetail, type SignalSummary } from '@sos/shared';
import { api, type DraftQueue } from './api';
import { codeOf } from './Auth';
import type { Draft } from './drafts';
import { Banner, Button, Card, CardSkeleton, ConditionTag, StatusTag, T, Timeline, styles, useColors, useText } from './ui';

type Page = { items: SignalSummary[]; nextCursor: string | null };

export function Mine({ queue, version, onQueueChanged, onReport }: { queue: DraftQueue; version: number; onQueueChanged: () => void; onReport: () => void }) {
  const { tr, locale } = useText();
  const colors = useColors();
  const [items, setItems] = useState<SignalSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [open, setOpen] = useState<SignalDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (after?: string) => {
      setBusy(true);
      try {
        const page = await api.request<Page>(`/signals?limit=20&mine=true${after ? `&cursor=${after}` : ''}`);
        setItems((old) => (after ? [...(old ?? []), ...page.items] : page.items));
        setCursor(page.nextCursor);
        setError('');
      } catch (e) {
        setError(errorText(locale, codeOf(e)));
        setItems((old) => old ?? []);
      } finally {
        setBusy(false);
      }
    },
    [locale]
  );

  useEffect(() => {
    void load();
    void queue.list().then(setDrafts);
    // An expanded case follows live updates too.
    if (open) api.request<SignalDetail>(`/signals/${open.id}`).then(setOpen, () => {});
  }, [load, queue, version]);

  async function toggle(id: string) {
    if (open?.id === id) return setOpen(null);
    try {
      setOpen(await api.request<SignalDetail>(`/signals/${id}`));
    } catch (e) {
      setError(errorText(locale, codeOf(e)));
    }
  }

  async function sendDrafts() {
    setBusy(true);
    await queue.flush(true);
    onQueueChanged();
    setBusy(false);
  }

  return (
    <FlatList
      data={items ?? []}
      keyExtractor={(s) => s.id}
      contentContainerStyle={styles.screen}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => load()} colors={[colors.bright]} />}
      onEndReached={() => cursor && !busy && load(cursor)}
      ListHeaderComponent={
        <View style={styles.gap8}>
          <T kind="title" accessibilityRole="header">
            {tr('navMine')}
          </T>
          {!!error && <Banner retry={() => load()}>{error}</Banner>}
          {drafts.length > 0 && (
            <Card>
              <View style={styles.row}>
                <WifiOff size={20} color={colors.ink} />
                <T kind="strong" style={styles.fill}>
                  {tr('drafts')}: {drafts.length}
                </T>
              </View>
              {drafts.map((d) => (
                <View key={d.id} style={styles.gap4}>
                  <View style={styles.between}>
                    <ConditionTag condition={d.form.condition} />
                    <Button kind="quiet" label={tr('cancel')} onPress={() => queue.discard(d.id).then(onQueueChanged)} />
                  </View>
                  {d.error && <T kind="muted">{errorText(locale, d.error)}</T>}
                  {d.error === 'duplicate_signal' && (
                    <Button
                      label={tr('sendAnyway')}
                      disabled={busy}
                      onPress={async () => {
                        await queue.retry(d.id, { confirmDuplicate: true });
                        await sendDrafts();
                      }}
                    />
                  )}
                </View>
              ))}
              <Button icon={CloudUpload} label={tr('sendDrafts')} disabled={busy} onPress={sendDrafts} />
            </Card>
          )}
          {items === null && <CardSkeleton />}
        </View>
      }
      ListEmptyComponent={
        items === null || error ? undefined : (
          <Card>
            <T>{tr('noMine')}</T>
            <Button icon={Camera} label={tr('reportAnimal')} onPress={onReport} />
          </Card>
        )
      }
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open?.id === item.id }} onPress={() => toggle(item.id)}>
          <Card selected={open?.id === item.id}>
            <View style={styles.between}>
              <ConditionTag condition={item.condition} />
              <StatusTag status={item.status} />
            </View>
            <T kind="strong">{[item.city, oblastName(item.oblast, locale)].filter(Boolean).join(', ')}</T>
            <T kind="muted">
              {item.species} · {relativeTime(item.createdAt, locale)}
            </T>
            <T kind="mono">{formatCoords(item.lat, item.lng)}</T>
            <T kind="mono">ID {item.id.slice(0, 8)}</T>
            {item.claimedByOrgName && (
              <T kind="muted">
                {tr('claimedBy')} {item.claimedByOrgName}
              </T>
            )}
            {open?.id === item.id && (
              <>
                <Timeline status={open.status} />
                {open.logs
                  .filter((log) => log.note)
                  .map((log) => (
                    <T key={log.id} kind="muted">
                      {new Date(log.createdAt).toLocaleTimeString(locale === 'bg' ? 'bg-BG' : 'en-GB')} {log.note}
                    </T>
                  ))}
              </>
            )}
          </Card>
        </Pressable>
      )}
    />
  );
}
