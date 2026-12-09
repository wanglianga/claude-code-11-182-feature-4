import { useState } from 'react';
import { useCleansing, useLang } from '../state/store';
import { CLEANSING_BUDGET_MS, getSettings } from '../lib/cleansing';
import type { StringKey } from '../i18n/strings';
import type { CleansingStatus } from '../types';

const HELP_HREF = `${import.meta.env.BASE_URL}help.html`;

function HelpLink({ testid }: { testid: string }) {
  const { t } = useLang();
  return (
    <a className="btn btn-ghost help-link" data-testid={testid} href={HELP_HREF}>
      ? {t('nav.help')}
    </a>
  );
}

/** 站员入口：打开确认弹窗后才真正开始清理（未经二次确认不触发任何清除）。 */
export function CleansingEntryButton() {
  const { t } = useLang();
  const { startCleansing } = useCleansing();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await startCleansing();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <>
      <button type="button" className="header-link" data-testid="nav-cleanse" onClick={() => setOpen(true)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 7h16M9 7V5h6v2m-8 0l1 13h8l1-13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="label-text">{t('cleanse.navEntry')}</span>
      </button>

      {open && (
        <div className="modal-overlay" data-testid="cleanse-confirm-modal">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cleanse-modal-title">
            <h3 id="cleanse-modal-title">{t('cleanse.confirmTitle')}</h3>
            <p>{t('cleanse.confirmBody')}</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" data-testid="cleanse-confirm-cancel" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btn-amber" data-testid="cleanse-confirm-start" disabled={busy} aria-busy={busy} onClick={() => void confirm()}>
                {t('cleanse.start')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function RetainedSettings() {
  const { t } = useLang();
  const s = getSettings();
  const rows: { label: string; value: string }[] = [
    { label: t('settings.lang'), value: s.lang === 'ar' ? t('lang.ar') : t('lang.zh') },
    { label: t('settings.entryMode'), value: s.entryMode === 'fallback' ? t('font.modeFallback') : t('font.modeDetail') },
    { label: t('settings.soundCue'), value: s.soundCue ? t('settings.on') : t('settings.off') },
    { label: t('settings.reduceMotion'), value: s.reduceMotion ? t('settings.on') : t('settings.off') },
    { label: t('settings.highContrast'), value: s.highContrast ? t('settings.on') : t('settings.off') },
  ];
  return (
    <ul className="retained-list" data-testid="cleanse-retained">
      {rows.map((r, i) => (
        <li key={r.label} data-testid={`retained-${i + 1}`}>
          <span>{i + 1}. {r.label}</span>
          <span className="rect-code retained-value">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

function PurgedSummary({ status }: { status: CleansingStatus }) {
  const { t } = useLang();
  const allKeys = [...status.purged.localStorageKeys, ...status.purged.sessionStorageKeys];
  return (
    <div className="purged-box" data-testid="cleanse-purged">
      <div className="field-label">{t('cleanse.purged')}</div>
      <ul className="purged-list">
        {allKeys.length === 0 && <li className="muted small">—</li>}
        {allKeys.map((k) => (
          <li key={k} className="rect-code small" data-testid="purged-key">{k}</li>
        ))}
        {status.purged.cacheNames.map((c) => (
          <li key={`cache-${c}`} className="rect-code small" data-testid="purged-cache">cache:{c}</li>
        ))}
      </ul>
    </div>
  );
}

/** 清理进行中：冷开的新页面与发起页都停在此门，直到站员启用。 */
export function CleansingGate({ status }: { status: CleansingStatus }) {
  const { t } = useLang();
  const { activate } = useCleansing();
  const running = status.phase === 'cleansing';
  return (
    <main className="cleanse-screen" data-testid="cleanse-gate" data-phase={status.phase}>
      <div className="card cleanse-card">
        <div className={`cleanse-spinner ${running ? 'is-spinning' : ''}`} aria-hidden="true" />
        <h1 data-testid="cleanse-gate-title">{running ? t('cleanse.runningTitle') : t('cleanse.readyTitle')}</h1>
        <p className="muted">{running ? t('cleanse.runningBody') : t('cleanse.readyBody')}</p>

        <ol className="cleanse-steps" data-testid="cleanse-steps">
          {status.steps.map((s) => (
            <li key={s.key} data-testid={`cleanse-step-${s.key}`} className="cleanse-step done">
              ✓ {t(`cleanse.step.${s.key}` as StringKey)}
              <span className="rect-code small muted">{s.atMs.toFixed(1)} ms</span>
            </li>
          ))}
        </ol>

        {status.phase === 'ready' && (
          <>
            <RetainedSettings />
            <PurgedSummary status={status} />
            <div className="duration-line" data-testid="cleanse-duration">
              {t('cleanse.duration')}：
              <span className="rect-code">{status.durationMs?.toFixed(1)} ms</span>
              <span className={`budget-badge ${(status.durationMs ?? 0) <= CLEANSING_BUDGET_MS ? 'ok' : 'bad'}`} data-testid="cleanse-budget-badge">
                ≤ {CLEANSING_BUDGET_MS} ms {(status.durationMs ?? 0) <= CLEANSING_BUDGET_MS ? '✓' : '✗'}
              </span>
            </div>
            <button type="button" className="btn btn-primary btn-lg btn-block" data-testid="cleanse-activate" onClick={activate}>
              {t('cleanse.activate')}
            </button>
          </>
        )}
        <HelpLink testid="cleanse-gate-help" />
      </div>
    </main>
  );
}

/** bfcache/缓存恢复的旧页面：顾客纪元已变，内容封存，只能重载。 */
export function StaleScreen() {
  const { t } = useLang();
  return (
    <main className="cleanse-screen" data-testid="cleanse-stale">
      <div className="card cleanse-card">
        <div className="stale-icon" aria-hidden="true">🔒</div>
        <h1>{t('cleanse.staleTitle')}</h1>
        <p className="muted">{t('cleanse.staleBody')}</p>
        <button type="button" className="btn btn-primary btn-lg btn-block" data-testid="cleanse-stale-reload" onClick={() => window.location.reload()}>
          ↻ {t('common.reload')}
        </button>
        <HelpLink testid="cleanse-stale-help" />
      </div>
    </main>
  );
}
