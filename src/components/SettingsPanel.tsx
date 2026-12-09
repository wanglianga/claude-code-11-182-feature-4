import { useEffect, useState } from 'react';
import { getSettings, subscribeSettings, updateSettings } from '../lib/cleansing';
import { useLang } from '../state/store';
import type { BaseSettings } from '../types';
import type { StringKey } from '../i18n/strings';

/**
 * 五项已批准车机基础设置：语言 / 默认办理入口 / 提示音 / 减弱动态 / 高对比。
 * 数据源为 cleansing 模块单例（localStorage 白名单键），换客清理后原样保留。
 */
export default function SettingsPanel() {
  const { t, lang } = useLang();
  const [settings, setSettings] = useState<BaseSettings>(getSettings);

  useEffect(() => subscribeSettings(setSettings), []);

  return (
    <section className="card settings-card" data-testid="base-settings">
      <h2 className="section-title">
        <span className="num" aria-hidden="true">⚙</span>
        {t('settings.title')}
      </h2>

      <div className="settings-grid">
        <div className="setting-row" data-testid="setting-lang">
          <span className="field-label">{t('settings.lang')}</span>
          <div className="seg-state" role="group" aria-label={t('settings.lang')}>
            {(['zh', 'ar'] as const).map((l) => (
              <button
                key={l}
                type="button"
                data-state={l}
                data-testid={`setting-lang-${l}`}
                aria-pressed={settings.lang === l}
                onClick={() => updateSettings({ lang: l })}
              >
                {l === 'zh' ? '中文' : 'العربية'}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row" data-testid="setting-entry-mode">
          <span className="field-label">{t('settings.entryMode')}</span>
          <div className="seg-state" role="group" aria-label={t('settings.entryMode')}>
            {(['fallback', 'detail'] as const).map((m) => (
              <button
                key={m}
                type="button"
                data-state={m}
                data-testid={`setting-entry-${m}`}
                aria-pressed={settings.entryMode === m}
                onClick={() => updateSettings({ entryMode: m })}
              >
                {m === 'fallback' ? t('font.modeFallback') : t('font.modeDetail')}
              </button>
            ))}
          </div>
        </div>

        {([
          ['soundCue', 'setting-sound', 'settings.soundCue'],
          ['reduceMotion', 'setting-motion', 'settings.reduceMotion'],
          ['highContrast', 'setting-contrast', 'settings.highContrast'],
        ] as const).map(([key, testid, labelKey]) => (
          <label className="switch-check setting-row" key={key} data-testid={testid}>
            <input
              type="checkbox"
              checked={settings[key]}
              onChange={(e) => updateSettings({ [key]: e.target.checked } as Partial<BaseSettings>)}
            />
            <span className="field-label">{t(labelKey as StringKey)}</span>
            <span className={`setting-badge ${settings[key] ? 'on' : 'off'}`} data-testid={`${testid}-badge`}>
              {settings[key] ? t('settings.on') : t('settings.off')}
            </span>
          </label>
        ))}
      </div>

      <p className="small muted" style={{ marginTop: 10 }} data-testid="settings-retained-hint">
        {t('settings.retainedHint')}
        <span className="rect-code" style={{ marginInlineStart: 6 }}>lang={settings.lang}</span>
        <span className="rect-code"> entry={settings.entryMode}</span>
        <span className="rect-code"> sound={String(settings.soundCue)}</span>
        <span className="rect-code"> motion={String(settings.reduceMotion)}</span>
        <span className="rect-code"> contrast={String(settings.highContrast)}</span>
        <span className="rect-code" style={{ marginInlineStart: 6 }}>ui-lang={lang}</span>
      </p>
    </section>
  );
}
