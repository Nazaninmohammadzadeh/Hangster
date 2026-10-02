'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { getApiUrl, getWsUrl } from '@/lib/config';
import { checkRealtime, fetchHealth, type HealthResult, type RealtimeResult } from '@/lib/health';
import {
  buildStatusView,
  type CheckState,
  type RowCheck,
  type StatusSummary,
} from '@/lib/status-view';

const SUMMARY_STYLE: Record<StatusSummary, { symbol: string; className: string }> = {
  checking: { symbol: '…', className: 'text-muted' },
  ok: { symbol: '✓', className: 'text-success' },
  degraded: { symbol: '!', className: 'text-warning' },
  unreachable: { symbol: '✕', className: 'text-danger' },
};

const CHECK_STYLE: Record<RowCheck['state'], { symbol: string; className: string }> = {
  pending: { symbol: '…', className: 'text-muted' },
  unknown: { symbol: '–', className: 'text-muted' },
  ok: { symbol: '✓', className: 'text-success' },
  error: { symbol: '✕', className: 'text-danger' },
};

const SUMMARY_KEY = {
  checking: 'checking',
  ok: 'allOk',
  degraded: 'degraded',
  unreachable: 'unreachable',
} as const;

const noopSubscribe = () => () => {};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Live diagnostics: real /api/health/ request + real /ws/health/ round trip. */
export function SystemStatus() {
  const t = useTranslations('status');
  // The backend URL depends on window.location, so it is only known on the client.
  const apiUrl = useSyncExternalStore(noopSubscribe, getApiUrl, () => null);
  const [health, setHealth] = useState<CheckState<HealthResult>>({ status: 'pending' });
  const [realtime, setRealtime] = useState<CheckState<RealtimeResult>>({ status: 'pending' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchHealth(getApiUrl()).then(
      (data) => !cancelled && setHealth({ status: 'success', data }),
      (error: unknown) => !cancelled && setHealth({ status: 'error', error: errorMessage(error) }),
    );
    checkRealtime(getWsUrl()).then(
      (data) => !cancelled && setRealtime({ status: 'success', data }),
      (error: unknown) =>
        !cancelled && setRealtime({ status: 'error', error: errorMessage(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = () => {
    setHealth({ status: 'pending' });
    setRealtime({ status: 'pending' });
    setAttempt((value) => value + 1);
  };

  const view = buildStatusView(health, realtime);
  const isChecking = view.summary === 'checking';
  const summaryStyle = SUMMARY_STYLE[view.summary];
  const summaryText = t(SUMMARY_KEY[view.summary]);

  const checkText = (check: RowCheck) => {
    const state = t(`state.${check.state}`);
    return check.state === 'ok'
      ? `${state} · ${t('latency', { ms: Math.round(check.latencyMs) })}`
      : state;
  };
  const offsetText =
    view.clockOffsetMs === null
      ? t('notAvailable')
      : t('offset', { sign: view.clockOffsetMs > 0 ? '+' : '', ms: view.clockOffsetMs });

  return (
    <section
      aria-labelledby="system-status-title"
      data-testid="system-status"
      className="border-border bg-surface flex flex-col gap-5 rounded-3xl border p-6 shadow-sm">
      <header className="flex flex-col gap-0.5">
        <h2 id="system-status-title" className="text-xl font-bold">
          {t('title')}
        </h2>
        <p className="text-muted text-xs font-medium">{t('subtitle')}</p>
      </header>

      <p
        role="status"
        data-testid="system-status-summary"
        className="bg-background flex items-center gap-2 rounded-xl px-4 py-2.5 font-bold">
        <span aria-hidden className={summaryStyle.className}>
          {summaryStyle.symbol}
        </span>
        {summaryText}
      </p>
      {view.summary === 'unreachable' ? (
        <p className="text-muted text-sm">{t('unreachableHint')}</p>
      ) : null}

      <dl className="flex flex-col gap-2.5 text-sm">
        {view.rows.map(({ key, check }) => {
          const style = CHECK_STYLE[check.state];
          return (
            <div key={key} data-testid={`status-row-${key}`}>
              <div className="flex items-center justify-between gap-4">
                <dt>{t(`rows.${key}`)}</dt>
                <dd className={`font-bold ${style.className}`}>
                  <span aria-hidden>{style.symbol} </span>
                  {checkText(check)}
                </dd>
              </div>
              {check.state === 'error' && check.detail ? (
                <p className="text-muted mt-0.5 line-clamp-2 text-xs">{check.detail}</p>
              ) : null}
            </div>
          );
        })}
        <div
          className="flex items-center justify-between gap-4"
          data-testid="status-row-clockOffset">
          <dt>{t('rows.clockOffset')}</dt>
          <dd className="font-bold">{offsetText}</dd>
        </div>
      </dl>

      <div className="border-border flex flex-col gap-0.5 border-t pt-3">
        <span className="text-muted text-xs">{t('backendUrl')}</span>
        <code className="font-mono text-xs" data-testid="status-backend-url">
          {apiUrl ?? '…'}
        </code>
      </div>

      <button
        type="button"
        onClick={retry}
        disabled={isChecking}
        aria-busy={isChecking}
        className="bg-surface-strong min-h-12 rounded-full px-6 font-bold transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50">
        {t('retry')}
      </button>
    </section>
  );
}
