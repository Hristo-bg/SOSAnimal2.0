import * as Crypto from 'expo-crypto';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import Camera from 'lucide-react-native/icons/camera';
import Check from 'lucide-react-native/icons/check';
import ImageIcon from 'lucide-react-native/icons/image';
import LocateFixed from 'lucide-react-native/icons/locate-fixed';
import MapPin from 'lucide-react-native/icons/map-pin';
import Send from 'lucide-react-native/icons/send';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import WifiOff from 'lucide-react-native/icons/wifi-off';
import X from 'lucide-react-native/icons/x';
import { useEffect, useState } from 'react';
import { BackHandler, Image, Modal, Platform, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  LIMITS,
  OBLASTS,
  REPORT_CONDITIONS,
  errorText,
  fill,
  formatCoords,
  isInBulgaria,
  nearestOblast,
  oblastName,
  type AiResult,
  type ReportCondition,
  type SignalDetail
} from '@sos/shared';
import { api, preparePhoto, removePhoto, scanCache, scanPhoto, type DraftQueue } from './api';
import { codeOf } from './Auth';
import { currentPosition, pickPhoto } from './platform';
import { ActionBar, Banner, Button, Card, CardSkeleton, ConditionTag, Field, Screen, T, Tag, Timeline, styles, useColors, useText } from './ui';

interface Photo {
  uri: string;
  scanning: boolean;
  result?: AiResult;
  error?: string;
}

type Step = 1 | 2 | 3 | 'done';

function Triage({ result }: { result: AiResult }) {
  const { tr, locale } = useText();
  if (!result.is_animal) return <Banner>{tr('notAnimal')}</Banner>;
  return (
    <View style={styles.gap8}>
      <View style={styles.row}>
        <ConditionTag condition={result.condition} />
        <Tag label={`${tr('urgency')} ${result.urgency_score}/5`} />
      </View>
      {/* Safety comes before anything else the scan says. */}
      <Banner icon={ShieldAlert} title={tr('beforeTouch')}>
        {locale === 'bg' ? result.first_aid_bg : result.first_aid_en}
      </Banner>
      {result.observed_signs.length > 0 && (
        <View>
          <T kind="muted">{tr('observed')}</T>
          {result.observed_signs.map((sign) => (
            <T key={sign}>• {sign}</T>
          ))}
        </View>
      )}
      <T kind="muted">{tr('triageDisclaimer')}</T>
    </View>
  );
}

function Confirmation({ queue, draftId, version, onNew }: { queue: DraftQueue; draftId: string; version: number; onNew: () => void }) {
  const { tr, locale } = useText();
  const colors = useColors();
  const signalId = queue.sentId(draftId);
  const [detail, setDetail] = useState<SignalDetail | null>(null);
  const [refused, setRefused] = useState<string>();

  // A saved draft can still be refused when it finally goes out; say so instead of promising delivery.
  useEffect(() => {
    void queue.list().then((drafts) => setRefused(drafts.find((d) => d.id === draftId)?.error));
  }, [queue, draftId, version]);

  // Refetches on every live update, and picks the id up once a saved draft finally goes out.
  useEffect(() => {
    if (signalId) api.request<SignalDetail>(`/signals/${signalId}`).then(setDetail, () => {});
  }, [signalId, version]);

  return (
    <>
      <Screen>
        {signalId ? (
          <>
            <Check size={32} color={colors.tones.resolved.ink} strokeWidth={2.5} />
            <T kind="title" accessibilityRole="header">
              {tr('received')}
            </T>
            <Card>
              <T kind="muted">{tr('signalId')}</T>
              <T kind="mono" selectable style={{ fontSize: 12 }}>
                {signalId}
              </T>
              {detail && (
                <T kind="mono" selectable>
                  {formatCoords(detail.lat, detail.lng)}
                </T>
              )}
            </Card>
            <Card>
              {detail ? <Timeline status={detail.status} /> : <Timeline status="PENDING" />}
              {detail?.claimedByOrgName && (
                <T kind="muted">
                  {tr('claimedBy')} {detail.claimedByOrgName}
                </T>
              )}
            </Card>
          </>
        ) : refused ? (
          <Banner title={tr('offlineSaved')}>{errorText(locale, refused) + ' ' + tr('seeMine')}</Banner>
        ) : (
          <Banner icon={WifiOff} title={tr('offlineSaved')}>
            {tr('savedOffline')}
          </Banner>
        )}
        <Banner>{tr('emergency')}</Banner>
      </Screen>
      <ActionBar>
        <Button kind="primary" icon={Camera} label={tr('newReport')} onPress={onNew} />
      </ActionBar>
    </>
  );
}

export function Report({ queue, active, version, onQueueChanged }: { queue: DraftQueue; active: boolean; version: number; onQueueChanged: () => void }) {
  const { tr, locale } = useText();
  const colors = useColors();
  const [step, setStep] = useState<Step>(1);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [condition, setCondition] = useState<ReportCondition>('wounded');
  const [description, setDescription] = useState('');
  const [species, setSpecies] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [oblast, setOblast] = useState('BG-22');
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [draftId, setDraftId] = useState('');
  const [duplicate, setDuplicate] = useState(false);

  const update = (uri: string, patch: Partial<Photo>) => setPhotos((all) => all.map((p) => (p.uri === uri ? { ...p, ...patch } : p)));

  async function addPhoto(source: 'camera' | 'library') {
    setMessage('');
    const asset = await pickPhoto(source);
    if (!asset) return;
    let uri: string;
    try {
      uri = await preparePhoto(asset.uri, asset.width, Crypto.randomUUID());
    } catch {
      setMessage(errorText(locale, 'invalid_image'));
      return;
    }
    setPhotos((all) => [...all, { uri, scanning: true }]);
    await scan(uri);
  }

  async function scan(uri: string) {
    update(uri, { scanning: true, error: undefined });
    try {
      const result = await scanPhoto(uri);
      scanCache.set(uri, result.scanId);
      update(uri, { scanning: false, result: result.result });
      const c = result.result.condition;
      if (c === 'wounded' || c === 'dead' || c === 'distressed') setCondition(c);
    } catch (error) {
      // Offline is fine: the queue scans before sending.
      update(uri, { scanning: false, error: codeOf(error) });
    }
  }

  async function locate() {
    setLocating(true);
    setMessage('');
    try {
      const here = await currentPosition();
      if (!here) return setMessage(tr('locationNeeded'));
      setPoint(here);
      setOblast(nearestOblast(here.lat, here.lng));
    } catch {
      setMessage(tr('locationNeeded'));
    } finally {
      setLocating(false);
    }
  }

  // GPS fills itself in on reaching step 2.
  useEffect(() => {
    if (step === 2 && !point) void locate();
  }, [step]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !active || step === 1 || step === 'done') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setStep(step === 3 ? 2 : 1);
      return true;
    });
    return () => back.remove();
  }, [active, step]);

  function reset() {
    setPhotos([]);
    setDescription('');
    setSpecies('');
    setCity('');
    setPoint(null);
    setDuplicate(false);
    setMessage('');
    setStep(1);
  }

  /** Sends one queued draft and says what became of it. */
  async function deliver(id: string) {
    setBusy(true);
    setMessage('');
    await queue.flush(true);
    const left = (await queue.list()).find((d) => d.id === id);
    setDuplicate(left?.error === 'duplicate_signal');
    if (!left || !left.error) setStep('done');
    // Refused for good: the draft and its photos stay under "My signals" until the user removes it.
    else if (left.error !== 'duplicate_signal') {
      reset();
      setMessage(errorText(locale, left.error));
    }
    onQueueChanged();
    setBusy(false);
  }

  async function submit() {
    const id = Crypto.randomUUID();
    setDraftId(id);
    setBusy(true);
    await queue.add({
      id,
      photos: photos.map((p) => ({ uri: p.uri, scanId: scanCache.get(p.uri) })),
      form: { condition, species, description, city, oblast, ...point!, ...(phone ? { contactPhone: phone } : {}) },
      attempts: 0,
      nextAttemptAt: 0
    });
    await deliver(id);
  }

  const scanning = photos.some((p) => p.scanning);
  const noAnimal = photos.length > 0 && photos.every((p) => p.result && !p.result.is_animal);

  if (step === 'done') {
    return (
      <Confirmation
        queue={queue}
        draftId={draftId}
        version={version}
        onNew={() => {
          reset();
        }}
      />
    );
  }

  const header = (
    <View style={styles.gap8}>
      <T kind="muted">{fill(tr('stepOf'), { n: step })}</T>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[1, 2, 3].map((n) => (
          <View key={n} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: n <= step ? colors.brandInk : colors.stone }} />
        ))}
      </View>
      <T kind="title" accessibilityRole="header">
        {tr(step === 1 ? 'stepPhoto' : step === 2 ? 'stepPlace' : 'stepSend')}
      </T>
    </View>
  );

  return (
    <>
      <Screen key={step}>
        {header}

        {step === 1 && (
          <>
            {photos.length === 0 && <Banner icon={ShieldAlert}>{tr('keepDistance')}</Banner>}
            {photos.map((photo) => (
              <Card key={photo.uri}>
                <Image source={{ uri: photo.uri }} style={styles.photo} accessibilityLabel={tr('photo')} />
                {photo.scanning && (
                  <>
                    <T kind="strong">{tr('scanning')}</T>
                    <CardSkeleton rows={1} />
                  </>
                )}
                {photo.error && <Banner retry={() => scan(photo.uri)}>{errorText(locale, photo.error)}</Banner>}
                {photo.result && <Triage result={photo.result} />}
                <Button
                  kind="quiet"
                  icon={X}
                  label={tr('cancel')}
                  disabled={photo.scanning}
                  onPress={() => {
                    removePhoto(photo.uri);
                    setPhotos((all) => all.filter((p) => p.uri !== photo.uri));
                  }}
                />
              </Card>
            ))}
            {photos.length > 0 && photos.length < LIMITS.maxPhotos && <Button icon={Camera} label={tr('addPhoto')} onPress={() => addPhoto('camera')} />}
            {photos.length < LIMITS.maxPhotos && <Button kind="quiet" icon={ImageIcon} label={tr('fromGallery')} onPress={() => addPhoto('library')} />}
          </>
        )}

        {step === 2 && (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel={tr('condition')} style={styles.gap8}>
              {REPORT_CONDITIONS.map((value) => {
                const tone = colors.tones[value];
                const on = condition === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => setCondition(value)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, padding: 12, borderRadius: 12, borderWidth: 2, borderColor: on ? tone.ink : colors.line, backgroundColor: on ? tone.tint : colors.surface }}
                  >
                    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? tone.ink : colors.muted, alignItems: 'center', justifyContent: 'center' }}>
                      {on && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: tone.ink }} />}
                    </View>
                    <View style={styles.fill}>
                      <T kind="strong" style={{ color: tone.ink }}>
                        {tr(`condition_${value}`)}
                      </T>
                      <T kind="muted">{tr(`condHint_${value}`)}</T>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Card>
              {locating ? (
                <T>{tr('locating')}</T>
              ) : point ? (
                <View style={styles.row}>
                  <MapPin size={20} color={colors.ink} />
                  <T kind="mono" selectable style={{ color: colors.ink }}>
                    {formatCoords(point.lat, point.lng)}
                  </T>
                </View>
              ) : (
                <T>{tr('locationNeeded')}</T>
              )}
              <Button icon={LocateFixed} label={tr('getLocation')} disabled={locating} onPress={locate} />
            </Card>
            {point && !isInBulgaria(point.lat, point.lng) && <Banner>{tr('outsideBg')}</Banner>}
            <Button label={`${tr('oblast')}: ${oblastName(oblast, locale)}`} onPress={() => setPicking(true)} />
            <Field label={tr('address')} value={city} onChangeText={setCity} maxLength={60} />
            <Field label={tr('speciesOptional')} value={species} onChangeText={setSpecies} maxLength={40} />
            <Field label={tr('description')} value={description} onChangeText={setDescription} multiline maxLength={1000} />
            <Field label={tr('phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
          </>
        )}

        {step === 3 && (
          <>
            {duplicate && <Banner title={tr('duplicateNearby')}>{tr('duplicate')}</Banner>}
            <Card>
              <View style={styles.row}>
                <ConditionTag condition={condition} />
                <Tag label={`${tr('photo')}: ${photos.length}`} />
              </View>
              <T kind="strong">{[city, oblastName(oblast, locale)].filter(Boolean).join(', ')}</T>
              {point && <T kind="mono">{formatCoords(point.lat, point.lng)}</T>}
              {!!description && <T>{description}</T>}
              {!!phone && <T kind="mono">{phone}</T>}
            </Card>
            {photos.some((p) => !p.result) && <Banner icon={WifiOff}>{tr('savedOffline')}</Banner>}
          </>
        )}

        {!!message && <Banner>{message}</Banner>}
      </Screen>

      <ActionBar>
        {step === 1 &&
          (photos.length === 0 ? (
            <Button kind="primary" icon={Camera} label={tr('takePhoto')} onPress={() => addPhoto('camera')} />
          ) : (
            <Button kind="primary" icon={ArrowRight} label={tr('next')} disabled={scanning || noAnimal} onPress={() => setStep(2)} />
          ))}
        {step === 2 && (
          <View style={styles.actions}>
            <Button label={tr('back')} onPress={() => setStep(1)} />
            <View style={styles.fill}>
              <Button kind="primary" icon={ArrowRight} label={tr('next')} disabled={!point || locating} onPress={() => setStep(3)} />
            </View>
          </View>
        )}
        {step === 3 &&
          (duplicate ? (
            <>
              <Button
                kind="primary"
                icon={Send}
                label={tr('sendAnyway')}
                disabled={busy}
                onPress={async () => {
                  await queue.retry(draftId, { confirmDuplicate: true });
                  await deliver(draftId);
                }}
              />
              <Button
                kind="quiet"
                label={tr('cancel')}
                disabled={busy}
                onPress={async () => {
                  await queue.discard(draftId);
                  reset();
                  onQueueChanged();
                }}
              />
            </>
          ) : (
            <View style={styles.actions}>
              <Button label={tr('back')} disabled={busy} onPress={() => setStep(2)} />
              <View style={styles.fill}>
                <Button kind="primary" icon={Send} label={tr('submitSignal')} disabled={busy || !point || !photos.length} onPress={submit} />
              </View>
            </View>
          ))}
      </ActionBar>

      <Modal visible={picking} onRequestClose={() => setPicking(false)} animationType="slide">
        <SafeAreaView style={[styles.fill, { backgroundColor: colors.paper }]}>
          <Screen>
            <T kind="title">{tr('oblast')}</T>
            {OBLASTS.map((o) => (
              <Button
                key={o.code}
                icon={o.code === oblast ? Check : undefined}
                label={o[locale]}
                onPress={() => {
                  setOblast(o.code);
                  setPicking(false);
                }}
              />
            ))}
          </Screen>
        </SafeAreaView>
      </Modal>
    </>
  );
}
