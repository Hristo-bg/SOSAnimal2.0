// Pieces shared by the web site and the desktop renderer (not by Android).
import Check from 'lucide-react/icons/check';
import Copy from 'lucide-react/icons/copy';
import RotateCw from 'lucide-react/icons/rotate-cw';
import TriangleAlert from 'lucide-react/icons/triangle-alert';
import { Component, useCallback, useEffect, useState, type DependencyList, type ReactNode } from 'react';
import type { Locale, SignalStatus } from './constants';
import { ApiError } from './client';
import { errorText, t } from './i18n';
import { toneFor } from './tokens';

export class ErrorBoundary extends Component<{ locale: Locale; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="banner banner-error m-6">
        <TriangleAlert size={16} aria-hidden />
        <span>{t(this.props.locale, 'crashed')}</span>
        <button className="btn btn-sm" onClick={() => this.setState({ failed: false })}>
          {t(this.props.locale, 'retry')}
        </button>
      </div>
    );
  }
}

export const errorCode = (error: unknown) => (error instanceof ApiError ? error.code : 'internal');

export function useLoad<T>(load: () => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    load().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (error) => live && setState((s) => ({ data: s.data, error: errorCode(error), loading: false }))
    );
    return () => {
      live = false;
    };
    // `load` is recreated every render; the caller lists what should refetch.
  }, [...deps, tick]);
  return { ...state, reload: useCallback(() => setTick((n) => n + 1), []) };
}

/** A placeholder with the dimensions of what it stands for. */
export const Skeleton = ({ rows = 3, height = 48, label }: { rows?: number; height?: number; label: string }) => (
  <div aria-busy="true" aria-label={label} className="grid gap-2">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="skeleton" style={{ height }} />
    ))}
  </div>
);

export const Failed = ({ locale, code, retry }: { locale: Locale; code: string; retry: () => void }) => (
  <div role="alert" className="banner banner-error">
    <TriangleAlert size={16} aria-hidden />
    <span className="min-w-0 flex-1">{errorText(locale, code)}</span>
    <button className="btn btn-sm" onClick={retry}>
      <RotateCw size={16} aria-hidden />
      {t(locale, 'retry')}
    </button>
  </div>
);

export const ConditionTag = ({ locale, condition }: { locale: Locale; condition: 'wounded' | 'dead' | 'distressed' | 'healthy' | 'unclear' }) => (
  <span className={`tag tag-${toneFor(condition)}`}>{t(locale, `condition_${condition}`)}</span>
);

export const StatusTag = ({ locale, status }: { locale: Locale; status: SignalStatus }) => (
  <span className={status === 'RESOLVED' ? 'tag tag-resolved' : 'tag'}>
    {status === 'PENDING' && <span className="dot" aria-hidden />}
    {t(locale, `status_${status}`)}
  </span>
);

export function CopyButton({ locale, value, label }: { locale: Locale; value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-sm"
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => setCopied(true),
          () => setCopied(false)
        )
      }
      onBlur={() => setCopied(false)}
    >
      {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      <span aria-live="polite">{copied ? t(locale, 'copied') : (label ?? t(locale, 'copy'))}</span>
    </button>
  );
}

export const BrandMark = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <rect x="1" y="1" width="22" height="22" rx="6" fill="#1b6b42" />
    <path d="M12 5.5v8" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
    <circle cx="12" cy="18" r="1.75" fill="#ffffff" />
  </svg>
);
