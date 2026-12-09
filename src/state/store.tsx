import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  BaseSettings,
  CleansingStatus,
  EntryMode,
  HandoverRecord,
  Lang,
  Receipt,
  ReleaseRecord,
  Session,
} from '../types';
import { ACCOUNTS, buildSeedReceipts } from '../data/seed';
import { translate, type StringKey } from '../i18n/strings';
import { audit, exposeLastReceipt } from '../lib/audit';
import {
  activateNextGuest,
  applyVisualSettings,
  CLEANSING_KEY,
  ensureSettingsPersisted,
  exposeCleansingHook,
  getSettings,
  readCleansingStatus,
  readGeneration,
  runCleansing,
  subscribeSettings,
  updateSettings,
} from '../lib/cleansing';

const SESSION_KEY = 'station-session-v1';
const STATE_KEY = 'car-station-state-v1';

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
}

const LangContext = createContext<LangCtx | null>(null);

function initialLang(): Lang {
  try {
    const p = new URLSearchParams(window.location.search).get('lang');
    if (p === 'ar' || p === 'zh') return p;
  } catch {
    /* ignore */
  }
  return getSettings().lang;
}

export function LangProvider({ children }: { children: ReactNode }) {
  // 语言是五项保留设置之一：单一数据源为基础设置单例（localStorage 白名单保留）。
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    // URL 显式指定语言时（如 /?lang=ar）同步进保留设置，保证首帧脚本与 React 一致
    try {
      const p = new URLSearchParams(window.location.search).get('lang');
      if ((p === 'ar' || p === 'zh') && p !== getSettings().lang) updateSettings({ lang: p });
    } catch {
      /* ignore */
    }
    ensureSettingsPersisted();
    applyVisualSettings(getSettings());
    const unsub = subscribeSettings((s) => setLangState(s.lang));
    return unsub;
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang === 'ar' ? 'ar' : 'zh-CN';
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.className = `lang-${lang}${getSettings().reduceMotion ? ' reduce-motion' : ''}${getSettings().highContrast ? ' high-contrast' : ''}`;
    audit.setLang(lang);
  }, [lang]);

  const setLang = useCallback((l: Lang) => updateSettings({ lang: l }).lang, []);
  const t = useCallback((key: StringKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangCtx {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used within LangProvider');
  return ctx;
}

/* ----------------------------- 换客清理 Provider ----------------------------- */

interface CleansingCtx {
  status: CleansingStatus | null;
  /** 旧页面（bfcache/缓存恢复）发现顾客纪元已变化：会话永久封存，只能重载。 */
  stale: boolean;
  generation: number;
  startCleansing: () => Promise<CleansingStatus>;
  activate: () => void;
}

const CleansingContext = createContext<CleansingCtx | null>(null);

export function CleansingProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CleansingStatus | null>(() => readCleansingStatus());
  const [generation, setGeneration] = useState<number>(() => readGeneration());
  // 仅当本页从 bfcache/后台恢复且错过了其他页面完成的换客时置位；
  // 本页自己发起并启用的清理不算 stale（激活时同步更新该纪元）。
  const [stale, setStale] = useState(false);
  const bootRef = useRef(readGeneration());

  const refresh = useCallback(() => {
    const next = readCleansingStatus();
    setStatus(next);
    setGeneration(readGeneration());
    return next;
  }, []);

  useEffect(() => {
    exposeCleansingHook();

    const onStorage = (e: StorageEvent) => {
      if (e.key !== CLEANSING_KEY && e.key !== 'station-guest-generation-v1') return;
      const next = refresh();
      // 后台标签页回到前台时，若清理已在其他页面完成并启用，则本页封存
      if (document.visibilityState === 'visible' && !next && readGeneration() !== bootRef.current) {
        setStale(true);
      }
    };
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<CleansingStatus | null>).detail ?? readCleansingStatus();
      setStatus(detail);
      setGeneration(readGeneration());
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      const next = readCleansingStatus();
      if (next) {
        setStatus(next);
      } else if (readGeneration() !== bootRef.current) {
        // bfcache 恢复的是上一位顾客的旧文档：内容封存，只允许重载
        setStale(true);
      }
      setGeneration(readGeneration());
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const next = refresh();
      if (!next && readGeneration() !== bootRef.current) setStale(true);
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('station:cleansing', onCustom as EventListener);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('station:cleansing', onCustom as EventListener);
    };
  }, [refresh]);

  const startCleansing = useCallback(async () => {
    const result = await runCleansing();
    setStatus(result);
    setGeneration(result.generation);
    setStale(false);
    return result;
  }, []);

  const activate = useCallback(() => {
    activateNextGuest();
    // 本页完成启用：把基准纪元推进到当前，避免被误判为旧会话
    bootRef.current = readGeneration();
    setStatus(null);
    setGeneration(readGeneration());
    setStale(false);
  }, []);

  const value = useMemo(
    () => ({ status, stale, generation, startCleansing, activate }),
    [status, stale, generation, startCleansing, activate],
  );
  return <CleansingContext.Provider value={value}>{children}</CleansingContext.Provider>;
}

export function useCleansing(): CleansingCtx {
  const ctx = useContext(CleansingContext);
  if (!ctx) throw new Error('useCleansing must be used within CleansingProvider');
  return ctx;
}

interface SessionCtx {
  session: Session | null;
  login: (username: string, password: string) => boolean;
  loginQuick: (role: 'staff' | 'dispatcher') => void;
  logout: () => void;
}

const SessionContext = createContext<SessionCtx | null>(null);

function loadSession(): Session | null {
  // 清理进行/就绪时登录态已被清除，不恢复站员会话
  if (readCleansingStatus()) return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { status, stale } = useCleansing();
  const [session, setSession] = useState<Session | null>(loadSession);

  const persist = useCallback((s: Session | null) => {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  // 换客清理一旦开始（含本页/其他标签页/bfcache 恢复），强制退出站员登录
  useEffect(() => {
    if ((status || stale) && session) {
      setSession(null);
      persist(null);
    }
  }, [status, stale, session, persist]);

  const login = useCallback(
    (username: string, password: string) => {
      if (readCleansingStatus()) return false;
      const acc = ACCOUNTS.find((a) => a.username === username.trim() && a.password === password);
      if (!acc) return false;
      const s: Session = { username: acc.username, role: acc.role, displayName: acc.displayName };
      setSession(s);
      persist(s);
      return true;
    },
    [persist],
  );

  const loginQuick = useCallback(
    (role: 'staff' | 'dispatcher') => {
      if (readCleansingStatus()) return;
      const acc = ACCOUNTS.find((a) => a.role === role)!;
      const s: Session = { username: acc.username, role: acc.role, displayName: acc.displayName };
      setSession(s);
      persist(s);
    },
    [persist],
  );

  const logout = useCallback(() => {
    setSession(null);
    persist(null);
  }, [persist]);

  const value = useMemo(() => ({ session, login, loginQuick, logout }), [session, login, loginQuick, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionCtx {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within SessionProvider');
  return ctx;
}

interface StoreCtx {
  receipts: Receipt[];
  addReceipt: (r: Receipt) => void;
  submitHandover: (id: string, h: HandoverRecord) => void;
  decideRelease: (id: string, r: ReleaseRecord) => void;
  getReceipt: (id: string) => Receipt | undefined;
}

const StoreContext = createContext<StoreCtx | null>(null);

function loadReceipts(): Receipt[] {
  if (readCleansingStatus()) return [];
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Receipt[];
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch {
    /* ignore */
  }
  return buildSeedReceipts();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const { status, stale, generation } = useCleansing();
  const [receipts, setReceipts] = useState<Receipt[]>(loadReceipts);
  const first = useRef(true);
  const sealed = status !== null || stale;
  // 清理期间不落盘任何业务数据；启用后重新写入干净的种子数据
  useEffect(() => {
    if (sealed) return;
    if (first.current) first.current = false;
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(receipts));
    } catch {
      /* ignore */
    }
  }, [receipts, sealed]);

  // 清理开始：内存中的回执立即清空，旧页面恢复后同样不可见
  useEffect(() => {
    if (status) {
      setReceipts([]);
      exposeLastReceipt(null);
    }
  }, [status]);

  // 新客启用：恢复干净的演示种子（不含任何上一位顾客内容）
  useEffect(() => {
    if (!status && !stale && generation > 0) {
      setReceipts((prev) => (prev.length ? prev : buildSeedReceipts()));
    }
  }, [status, stale, generation]);

  const addReceipt = useCallback((r: Receipt) => {
    if (readCleansingStatus()) return;
    setReceipts((prev) => [r, ...prev]);
    exposeLastReceipt({ ...r, fontAudit: audit.getReport() });
  }, []);

  const submitHandover = useCallback((id: string, h: HandoverRecord) => {
    setReceipts((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'handed_over', handover: h } : r)));
  }, []);

  const decideRelease = useCallback((id: string, r: ReleaseRecord) => {
    setReceipts((prev) =>
      prev.map((rec) => (rec.id === id ? { ...rec, status: r.decision === 'released' ? 'released' : 'rejected', release: r } : rec)),
    );
  }, []);

  const getReceipt = useCallback((id: string) => receipts.find((r) => r.id === id), [receipts]);

  const value = useMemo(
    () => ({ receipts, addReceipt, submitHandover, decideRelease, getReceipt }),
    [receipts, addReceipt, submitHandover, decideRelease, getReceipt],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreCtx {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}

/** 生成回执编号：RCP-YYYYMMDD-XXXX（不用随机数，用时间+自增，避免同毫秒冲突）。 */
export function nextReceiptId(existing: Receipt[]): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const seq = existing.filter((r) => r.id.startsWith(`RCP-${ymd}`)).length + 1;
  return `RCP-${ymd}-${String(seq).padStart(3, '0')}`;
}

export type { BaseSettings, EntryMode };
