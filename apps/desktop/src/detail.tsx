import Check from 'lucide-react/icons/check';
import Copy from 'lucide-react/icons/copy';
import MapIcon from 'lucide-react/icons/map';
import Phone from 'lucide-react/icons/phone';
import ShieldAlert from 'lucide-react/icons/shield-alert';
import { useState } from 'react';
import { toast } from 'sonner';
import { errorText, formatCoords, oblastName, relativeTime, type SignalDetail, type SignalStatus } from '@sos/shared';
import { ConditionTag, Failed, Skeleton, StatusTag, errorCode, useLoad } from '@sos/shared/src/web-ui';
import { api, useApp } from './app';
import { SignalMap } from './map';
import { Collapsible } from './ui';
import { Photo, PhotoViewer } from './viewer';

export const when = (iso: string, locale: string) => new Date(iso).toLocaleString(locale === 'bg' ? 'bg-BG' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

/** Five vertical bars, rising with urgency. 4 and 5 are red. */
export const Urgency = ({ value, label }: { value: number; label: string }) => (
  <span className="inline-flex items-end gap-2" title={`${label} ${value}/5`}>
    <span className="flex items-end gap-[2px]" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} style={{ height: 4 + n * 2 }} className={`w-1 rounded-[1px] ${n > value ? 'bg-line' : value >= 4 ? 'bg-wounded' : value === 3 ? 'bg-distressed' : 'bg-muted'}`} />
      ))}
    </span>
    <span className="mono leading-none">
      <span className="sr-only">{label} </span>
      {value}/5
    </span>
  </span>
);

const STEPS: SignalStatus[] = ['PENDING', 'CLAIMED', 'EN_ROUTE', 'RESOLVED'];

function Stepper({ status }: { status: SignalStatus }) {
  const { tr } = useApp();
  const reached = STEPS.indexOf(status);
  if (reached < 0) return null;
  return (
    <ol className="flex items-start">
      {STEPS.map((step, i) => (
        <li key={step} aria-current={i === reached ? 'step' : undefined} className="relative flex-1">
          {i > 0 && <span className={`absolute top-3 right-1/2 left-[-50%] h-0.5 ${i <= reached ? 'bg-brand' : 'bg-stone'}`} />}
          <span className={`relative z-10 mx-auto grid h-6 w-6 place-items-center rounded-[6px] border-2 ${i <= reached ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-muted'}`}>
            {i < reached || status === 'RESOLVED' ? <Check size={14} aria-hidden /> : <span className="mono leading-none">{i + 1}</span>}
          </span>
          <span className={`mt-2 block text-center text-xs ${i === reached ? 'font-medium' : 'text-muted'}`}>{tr(`status_${step}`)}</span>
        </li>
      ))}
    </ol>
  );
}

export const DetailSkeleton = ({ label }: { label: string }) => (
  <div className="grid gap-4 p-6">
    <Skeleton rows={1} height={64} label={label} />
    <Skeleton rows={1} height={320} label={label} />
    <Skeleton rows={1} height={128} label={label} />
  </div>
);

export function Detail({ id }: { id: string }) {
  const { tr, locale, me, version, bump } = useApp();
  const detail = useLoad(() => api.request<SignalDetail>(`/signals/${id}`), [id, version]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState(0);
  const [showMap, setShowMap] = useState(false);

  async function act(path: string, body: object, done: string) {
    setBusy(true);
    try {
      await api.request(path, { method: 'POST', body });
      setNote('');
      toast.success(done);
    } catch (error) {
      toast.error(errorText(locale, errorCode(error)));
    } finally {
      setBusy(false);
      detail.reload();
      bump();
    }
  }

  const copy = (value: string, done: string) =>
    navigator.clipboard.writeText(value).then(
      () => toast.success(done),
      () => toast.error(errorText(locale, 'internal'))
    );

  if (detail.error) {
    return (
      <div className="p-6">
        <Failed locale={locale} code={detail.error} retry={detail.reload} />
      </div>
    );
  }
  const s = detail.data;
  if (!s || s.id !== id) return <DetailSkeleton label={tr('loading')} />;

  const verifiedOrg = me.organization?.status === 'verified';
  const mine = verifiedOrg && s.claimedByOrgId === me.organization?.id && (s.status === 'CLAIMED' || s.status === 'EN_ROUTE');
  const claimable = verifiedOrg && s.status === 'PENDING';
  const moderate = me.role === 'super_admin' && s.status !== 'RESOLVED' && s.status !== 'REJECTED';
  const coords = formatCoords(s.lat, s.lng);
  const shown = s.photoIds[Math.min(photo, s.photoIds.length - 1)];
  const setStatus = (status: 'EN_ROUTE' | 'RESOLVED' | 'PENDING') => act(`/signals/${id}/status`, { status, note }, tr('toastStatus'));

  return (
    <article className="enter flex min-h-full flex-col">
      <div className="grid gap-6 p-6">
        <header className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <ConditionTag locale={locale} condition={s.condition} />
            <StatusTag locale={locale} status={s.status} />
            <Urgency value={s.urgency} label={tr('urgency')} />
            <span className="mono text-muted ml-auto" title={when(s.createdAt, locale)}>
              {s.id.slice(0, 8)} · {relativeTime(s.createdAt, locale)}
            </span>
          </div>
          <h2 className="text-2xl">
            {s.species || tr(`condition_${s.condition}`)} · {[s.city, oblastName(s.oblast, locale)].filter(Boolean).join(', ')}
          </h2>
          {s.claimedByOrgName && (
            <p className="text-muted text-sm">
              {tr('claimedBy')} {s.claimedByOrgName}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono mr-2">{coords}</span>
            <button className="btn btn-sm" onClick={() => copy(`${s.lat.toFixed(6)}, ${s.lng.toFixed(6)}`, tr('toastCoords'))}>
              <Copy size={16} aria-hidden />
              {tr('copyCoords')}
            </button>
            <button className="btn btn-sm" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
              <MapIcon size={16} aria-hidden />
              {tr('showOnMap')}
            </button>
          </div>
          {showMap && <SignalMap className="h-64" items={[s]} selected={s.id} focus={{ lat: s.lat, lng: s.lng, zoom: 13 }} />}
          {s.outsideBulgaria && <p className="banner">{tr('outside')}</p>}
        </header>

        <Stepper status={s.status} />

        {shown && (
          <div className="grid gap-2">
            <PhotoViewer key={shown} signalId={s.id} photoId={shown} alt={`${tr('photo')} ${photo + 1}: ${s.species}`} />
            {s.photoIds.length > 1 && (
              <div className="flex gap-2">
                {s.photoIds.map((photoId, i) => (
                  <button key={photoId} aria-label={`${tr('photo')} ${i + 1}`} aria-pressed={i === photo} className={`rounded-[8px] border-2 ${i === photo ? 'border-brand' : 'border-transparent'}`} onClick={() => setPhoto(i)}>
                    <Photo signalId={s.id} photoId={photoId} className="h-16 w-16 rounded-[6px] object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {s.ai && (
          <section className="card grid gap-4">
            <h3 className="text-lg">{tr('triage')}</h3>
            <div>
              <p className="text-muted text-sm">{tr('observed')}</p>
              <ul className="mt-1 list-disc pl-6">
                {s.ai.observed_signs.map((sign) => (
                  <li key={sign}>{sign}</li>
                ))}
              </ul>
            </div>
            <div className="banner block">
              <Collapsible open title={tr('firstAid')} icon={<ShieldAlert size={16} aria-hidden />}>
                <p>{locale === 'bg' ? s.ai.first_aid_bg : s.ai.first_aid_en}</p>
              </Collapsible>
            </div>
            <p className="text-muted text-sm">{tr('triageDisclaimer')}</p>
          </section>
        )}

        <section className="grid gap-2">
          <h3 className="text-lg">{tr('reporter')}</h3>
          {s.description && <p>{s.description}</p>}
          {s.contactPhone ? (
            <div className="flex flex-wrap items-center gap-3">
              <Phone size={16} aria-hidden />
              <span className="mono">{s.contactPhone}</span>
              <button className="btn btn-sm" onClick={() => copy(s.contactPhone!, tr('toastPhone'))}>
                <Copy size={16} aria-hidden />
                {tr('copy')}
              </button>
            </div>
          ) : (
            <p className="text-muted text-sm">{tr(s.status === 'PENDING' ? 'phoneHidden' : 'noPhone')}</p>
          )}
        </section>

        <section className="grid gap-2">
          <h3 className="text-lg">{tr('rescueLog')}</h3>
          {s.logs.length > 0 && (
            <ol className="border-line border-t">
              {s.logs.map((log) => (
                <li key={log.id} className="border-line grid grid-cols-[128px_1fr] gap-3 border-b py-2 text-sm">
                  <span className="mono text-muted">{when(log.createdAt, locale)}</span>
                  <span>
                    {log.status && <span className="font-medium">{tr(`status_${log.status as SignalStatus}`)} </span>}
                    {log.note}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {(mine || moderate) && (
            <div className="grid justify-items-start gap-2">
              <label className="label w-full">
                {tr(moderate ? 'reason' : 'addNote')}
                <textarea className="field" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
              </label>
              {mine && (
                <button className="btn btn-sm" disabled={busy || note.trim().length < 2} onClick={() => act(`/signals/${id}/logs`, { note }, tr('toastStatus'))}>
                  {tr('addNote')}
                </button>
              )}
              {moderate && (
                <button className="btn btn-sm" disabled={busy || note.trim().length < 2} onClick={() => act(`/admin/signals/${id}/reject`, { reason: note }, tr('toastStatus'))}>
                  {tr('rejectFalse')}
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {(claimable || mine) && (
        <footer className="border-line bg-surface sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-3 border-t px-6 py-3">
          {claimable && (
            <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => act(`/signals/${id}/claim`, {}, tr('toastClaimed'))}>
              {tr('claim')}
            </button>
          )}
          {mine && (
            <>
              {s.status === 'CLAIMED' && (
                <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => setStatus('EN_ROUTE')}>
                  {tr('markEnRoute')}
                </button>
              )}
              <button className={s.status === 'EN_ROUTE' ? 'btn btn-primary btn-lg' : 'btn btn-lg'} disabled={busy} onClick={() => setStatus('RESOLVED')}>
                {tr('markResolved')}
              </button>
              <button className="link ml-auto" disabled={busy} onClick={() => setStatus('PENDING')}>
                {tr('release')}
              </button>
            </>
          )}
        </footer>
      )}
    </article>
  );
}
