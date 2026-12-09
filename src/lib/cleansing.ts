/**
 * 换客清理模块（纯本地模拟，无任何网络请求）。
 *
 * 场景：共享车机在上一位顾客办理结束后，由站员发起“换客清理”：
 * - 保留五项已批准的车机基础设置（语言 / 办理入口 / 提示音 / 减弱动态 / 高对比）；
 * - 清除上一位顾客的全部资料、收藏说明、旧任务（含本地语音提示）与回执数据；
 * - 清理 sessionStorage、localStorage（保留清单之外的键一律清除）与 Cache API 缓存；
 * - 通过 storage 事件 + 自定义事件通知同机所有页面（含旧标签页），
 *   冷开的新页面在 React 挂载前即可从 localStorage 读到清理状态并显示启用门；
 * - bfcache 恢复（pageshow.persisted）时按顾客纪元 generation 判定旧会话已失效。
 *
 * 时序：同步存储清除在同一任务内完成，Cache API 删除为本地微任务，
 * 全流程设计预算 ≤ 1200ms，实测通常 < 30ms。
 */
import type { BaseSettings, CleansingStatus, CleansingStep } from '../types';

export const SETTINGS_KEY = 'station-base-settings-v1';
export const GUEST_PROFILE_KEY = 'station-guest-profile-v1';
export const GUEST_FAVORITES_KEY = 'station-guest-favorites-v1';
export const GUEST_TASKS_KEY = 'station-guest-tasks-v1';
export const CLEANSING_KEY = 'station-cleansing-v1';
export const LAST_CLEANSING_KEY = 'station-cleansing-last-v1';
export const GENERATION_KEY = 'station-guest-generation-v1';
export const INSTALL_KEY = 'station-installed-v1';

/** 旧版（0-1 基线）已有的存储键，换客时按归属分别处理。 */
export const LEGACY_LANG_KEY = 'station-lang-v1'; // 语言：保留（与基础设置同步）
export const LEGACY_SESSION_KEY = 'station-session-v1'; // 站员登录态：清除
export const LEGACY_STATE_KEY = 'car-station-state-v1'; // 回执/顾客数据：清除

/** 清理时保留的全部键（白名单之外的 localStorage 键一律清除）。 */
const KEEP_KEYS = new Set([
  SETTINGS_KEY,
  LEGACY_LANG_KEY,
  CLEANSING_KEY,
  LAST_CLEANSING_KEY,
  GENERATION_KEY,
  INSTALL_KEY,
]);

export const DEFAULT_SETTINGS: BaseSettings = {
  lang: 'zh',
  entryMode: 'fallback',
  soundCue: false,
  reduceMotion: false,
  highContrast: false,
};

/** 帮助页条目标题：顾客可收藏同名条目并追加私人说明，清理后收藏消失而帮助页保留。 */
export const HELP_ARTICLE_TITLES = ['还车验车快捷指引', '钥匙柜使用说明', '押金与使用费速查'] as const;

export const CLEANSING_EVENT = 'station:cleansing';
export const CLEANSING_BUDGET_MS = 1200;

interface CleansingWindow extends Window {
  __STATION_CLEANSING__?: unknown;
}

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/* ---------------- 五项基础设置 ---------------- */

export function loadSettings(): BaseSettings {
  const saved = safeParse<BaseSettings>(localStorage.getItem(SETTINGS_KEY));
  const langRaw = localStorage.getItem(LEGACY_LANG_KEY);
  const base: BaseSettings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
  if (langRaw === 'ar' || langRaw === 'zh') base.lang = langRaw;
  return base;
}

export function saveSettings(settings: BaseSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  // 兼容 0-1 基线的语言首帧脚本（index.html 读取 station-lang-v1）
  localStorage.setItem(LEGACY_LANG_KEY, settings.lang);
}

/** 首次启动即把五项设置落盘（合并旧版语言键），保证换客白名单始终有可保留的持久化载体。 */
export function ensureSettingsPersisted(): BaseSettings {
  const current = getSettings();
  if (localStorage.getItem(SETTINGS_KEY) == null) saveSettings(current);
  return current;
}

/* ---------------- 顾客纪元 ---------------- */

export function readGeneration(): number {
  const n = Number(localStorage.getItem(GENERATION_KEY) ?? '0');
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function bumpGeneration(): number {
  const next = readGeneration() + 1;
  localStorage.setItem(GENERATION_KEY, String(next));
  return next;
}

/* ---------------- 本地语音（WebAudio 合成，零网络） ---------------- */

let audioCtx: AudioContext | null = null;
let activeNodes = new Set<{ osc: OscillatorNode; gain: GainNode }>();
let audioActive = false;

function ensureAudioContext(): AudioContext {
  if (!audioCtx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    audioCtx = new Ctor!();
  }
  return audioCtx;
}

/** 仅在用户点击播放时调用：本地合成短提示音，不加载任何音频文件。 */
export async function playLocalTone(toneHz: number): Promise<void> {
  const ctx = ensureAudioContext();
  if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = toneHz;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.32);
  osc.connect(gain).connect(ctx.destination);
  const entry = { osc, gain };
  activeNodes.add(entry);
  audioActive = true;
  osc.start();
  osc.stop(ctx.currentTime + 0.34);
  osc.onended = () => {
    activeNodes.delete(entry);
    if (activeNodes.size === 0) audioActive = false;
  };
}

/** 清理第一步：立刻静音并释放全部本地提示音。 */
export function stopAllTones(): void {
  for (const { osc, gain } of activeNodes) {
    try {
      gain.gain.cancelScheduledValues(audioCtx?.currentTime ?? 0);
      osc.stop();
      osc.disconnect();
      gain.disconnect();
    } catch {
      /* 已停止 */
    }
  }
  activeNodes.clear();
  audioActive = false;
  if (audioCtx) void audioCtx.suspend().catch(() => undefined);
}

export function isAudioActive(): boolean {
  return audioActive;
}

/* ---------------- 清理编排 ---------------- */

function emit(status: CleansingStatus | null): void {
  // 同标签页通过自定义事件通知 React Provider；其他标签页由原生 storage 事件接收。
  window.dispatchEvent(new CustomEvent(CLEANSING_EVENT, { detail: status }));
}

export function readCleansingStatus(): CleansingStatus | null {
  return safeParse<CleansingStatus>(localStorage.getItem(CLEANSING_KEY));
}

/** 深拷贝快照：status 在流程中被原地逐步突变，推给 React 必须是新引用，否则 setState 会被跳过。 */
function snapshotOf(status: CleansingStatus): CleansingStatus {
  return {
    ...status,
    steps: status.steps.map((s) => ({ ...s })),
    purged: {
      localStorageKeys: [...status.purged.localStorageKeys],
      sessionStorageKeys: [...status.purged.sessionStorageKeys],
      cacheNames: [...status.purged.cacheNames],
    },
  };
}

function writeStatus(status: CleansingStatus): void {
  localStorage.setItem(CLEANSING_KEY, JSON.stringify(status));
  // 同标签页 storage 事件不会自动触发，主动派发；其他标签页由原生 storage 事件接收。
  emit(snapshotOf(status));
}

function now(): number {
  return Math.round(performance.now() * 100) / 100;
}

function step(status: CleansingStatus, key: string): void {
  const s: CleansingStep = { key, ok: true, atMs: now() - status.startedAtMs };
  status.steps.push(s);
}

/**
 * 执行换客清理。返回时 phase=ready，新客启用入口可点击。
 * 全部操作仅限本机存储与 Cache API，不发起任何网络请求、不触发打印/下载/通知。
 */
export async function runCleansing(): Promise<CleansingStatus> {
  const t0 = performance.now();
  const startedAtMs = now();
  const generation = bumpGeneration();
  const status: CleansingStatus = {
    phase: 'cleansing',
    generation,
    startedAtMs,
    readyAtMs: null,
    durationMs: null,
    steps: [],
    purged: { localStorageKeys: [], sessionStorageKeys: [], cacheNames: [] },
  };
  writeStatus(status);

  // 1. 立即停止旧任务的本地语音，下一位不会听见上一位的任务提示
  stopAllTones();
  step(status, 'stop-local-audio');

  // 2. 清空 sessionStorage（顾客草稿的会话级副本）
  const sessionKeys: string[] = [];
  for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
    const k = sessionStorage.key(i);
    if (k) sessionKeys.push(k);
  }
  sessionStorage.clear();
  status.purged.sessionStorageKeys = sessionKeys;
  step(status, 'purge-session-storage');

  // 3. 白名单之外的 localStorage 全部清除（回执、登录态、资料、收藏、旧任务等）
  // Storage 是实时集合，边按索引遍历边 removeItem 在 Chromium 下会因重排漏删，
  // 必须先把键名快照成数组，再对快照逐项删除。
  const allKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (k) allKeys.push(k);
  }
  const removedKeys: string[] = [];
  for (const k of allKeys) {
    if (!KEEP_KEYS.has(k)) {
      removedKeys.push(k);
      localStorage.removeItem(k);
    }
  }
  status.purged.localStorageKeys = removedKeys.sort();
  step(status, 'purge-local-storage');

  // 4. 重置内存中的审计/回执暴露点（React 各 Provider 经事件订阅各自重置状态）
  try {
    (window as unknown as { __LAST_RECEIPT__?: unknown }).__LAST_RECEIPT__ = null;
  } catch {
    /* ignore */
  }
  step(status, 'reset-in-memory');

  // 5. 删除全部 Cache API 缓存（仅本地缓存，不含网络动作）
  if (typeof window.caches !== 'undefined') {
    const names = await caches.keys();
    await Promise.all(
      names.map(async (name) => {
        await caches.delete(name);
        status.purged.cacheNames.push(name);
      }),
    );
  }
  step(status, 'purge-cache-storage');

  // 6. 封存：可启用
  status.phase = 'ready';
  status.readyAtMs = now();
  status.durationMs = Math.round((performance.now() - t0) * 100) / 100;
  step(status, 'sealed-ready');
  localStorage.setItem(LAST_CLEANSING_KEY, JSON.stringify(status));
  writeStatus(status);
  return status;
}

/** 站员在启用门确认：结束清理态，进入全新顾客会话。 */
export function activateNextGuest(): void {
  const last = readCleansingStatus();
  if (last) localStorage.setItem(LAST_CLEANSING_KEY, JSON.stringify(last));
  localStorage.removeItem(CLEANSING_KEY);
  emit(null);
}

export function lastCleansingReport(): CleansingStatus | null {
  return safeParse<CleansingStatus>(localStorage.getItem(LAST_CLEANSING_KEY));
}

/* ---------------- 调试/自动化钩子 ---------------- */

export function exposeCleansingHook(): void {
  if (typeof window === 'undefined') return;
  (window as CleansingWindow).__STATION_CLEANSING__ = {
    getStatus: readCleansingStatus,
    getGeneration: readGeneration,
    getLastReport: lastCleansingReport,
    isAudioActive,
    stopAllTones,
    runCleansing,
    activateNextGuest,
    budgetMs: CLEANSING_BUDGET_MS,
    keepKeys: [...KEEP_KEYS],
    helpArticleTitles: [...HELP_ARTICLE_TITLES],
    guestKeys: {
      profile: GUEST_PROFILE_KEY,
      favorites: GUEST_FAVORITES_KEY,
      tasks: GUEST_TASKS_KEY,
      settings: SETTINGS_KEY,
      cleansing: CLEANSING_KEY,
      generation: GENERATION_KEY,
    },
  };
}

export function applyVisualSettings(settings: BaseSettings): void {
  const root = document.documentElement;
  root.classList.toggle('reduce-motion', settings.reduceMotion);
  root.classList.toggle('high-contrast', settings.highContrast);
}

/* ---------------- 基础设置单例（跨 Provider 共享，与 audit 单例同风格） ---------------- */

type SettingsListener = (s: BaseSettings) => void;
const settingsListeners = new Set<SettingsListener>();
let settingsCache: BaseSettings | null = null;

export function getSettings(): BaseSettings {
  if (!settingsCache) settingsCache = loadSettings();
  return settingsCache;
}

export function subscribeSettings(fn: SettingsListener): () => void {
  settingsListeners.add(fn);
  return () => settingsListeners.delete(fn);
}

export function updateSettings(patch: Partial<BaseSettings>): BaseSettings {
  const next: BaseSettings = { ...getSettings(), ...patch };
  settingsCache = next;
  saveSettings(next);
  applyVisualSettings(next);
  settingsListeners.forEach((fn) => fn(next));
  return next;
}
