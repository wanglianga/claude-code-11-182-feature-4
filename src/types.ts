export type Lang = 'zh' | 'ar';

export type Role = 'customer' | 'staff' | 'dispatcher';

export type AccountRole = 'staff' | 'dispatcher';

/**
 * 换客时必须保留的五项已批准基础设置（车机级，不随顾客清理）：
 * 1. 界面语言 lang；2. 办理入口 entryMode；3. 操作提示音 soundCue；
 * 4. 减弱动态效果 reduceMotion；5. 高对比显示 highContrast。
 */
export interface BaseSettings {
  lang: Lang;
  entryMode: EntryMode;
  soundCue: boolean;
  reduceMotion: boolean;
  highContrast: boolean;
}

/** 顾客资料（仅属于当前顾客，换客时清除）。 */
export interface GuestProfile {
  name: string;
  phone: string;
  /** 核对页草稿（已勾选的核对项），换客时清除。 */
  checks: Record<string, { order: number; atMs: number }>;
}

/** 收藏说明：可与站点帮助页条目同名，但携带顾客个人备注。 */
export interface FavoriteItem {
  id: string;
  title: string;
  note: string;
  createdAtMs: number;
}

/** 旧任务：含本地语音提示（WebAudio 合成，无外部资源），换客时必须停止并清除。 */
export interface GuestTask {
  id: string;
  title: string;
  transcript: string;
  /** 本地提示音频率（Hz），点击播放时用 AudioContext 合成，不产生任何网络请求。 */
  toneHz: number;
  createdAtMs: number;
}

export type CleansingStep = {
  key: string;
  ok: boolean;
  atMs: number;
};

/** 清理流程状态：写入 localStorage，供冷开的新页面在 React 挂载前读取。 */
export interface CleansingStatus {
  phase: 'cleansing' | 'ready';
  /** 清理开始即递增的顾客纪元；旧页面恢复后据此识别会话已失效。 */
  generation: number;
  startedAtMs: number;
  readyAtMs: number | null;
  durationMs: number | null;
  steps: CleansingStep[];
  /** 被清除的存储键与缓存，仅记录键名/数量，不含任何顾客内容。 */
  purged: { localStorageKeys: string[]; sessionStorageKeys: string[]; cacheNames: string[] };
}

export interface Account {
  username: string;
  password: string;
  role: AccountRole;
  displayName: string;
  displayNameAr: string;
}

export interface Session {
  username: string;
  role: AccountRole;
  displayName: string;
}

export type VehicleFieldKey = 'vehicle' | 'cabinet' | 'deposit' | 'fee';

export interface Vehicle {
  id: string;
  /** 车牌 / 车辆编号 */
  plate: string;
  plateAr: string;
  /** 车型名称（中文） */
  name: string;
  nameAr: string;
  /** 柜号（钥匙柜 / 储物柜编号） */
  cabinetNo: string;
  /** 押金，单位 CNY */
  deposit: number;
  /** 使用费（本单报价），单位 CNY */
  usageFee: number;
  /** 费率说明 */
  rateText: string;
  rateTextAr: string;
}

export interface CheckEvent {
  vehicleId: string;
  field: VehicleFieldKey;
  /** 交错核对的全局顺序，从 1 开始 */
  order: number;
  /** 相对导航起点的毫秒时间戳 */
  atMs: number;
}

export type EntryMode = 'fallback' | 'detail';

export type ReceiptStatus = 'confirmed' | 'handed_over' | 'released' | 'rejected';

export interface ConditionItem {
  key: string;
  state: 'ok' | 'issue' | 'na';
  note?: string;
}

export interface VehicleHandover {
  vehicleId: string;
  keyHanded: boolean;
  keyTag: string;
  condition: ConditionItem[];
  damageNote: string;
}

export interface HandoverRecord {
  staffUsername: string;
  staffName: string;
  atMs: number;
  atIso: string;
  keyCount: number;
  vehicles: VehicleHandover[];
}

export interface ReleaseRecord {
  dispatcherUsername: string;
  dispatcherName: string;
  atMs: number;
  atIso: string;
  decision: 'released' | 'rejected';
  gate: string;
  note: string;
}

export interface ResourceRow {
  url: string;
  file: string;
  kind: 'document' | 'script' | 'stylesheet' | 'font' | 'image' | 'other';
  initiatorType: string;
  startTime: number;
  duration: number;
  transferSize: number;
  encodedBodySize: number;
  decodedBodySize: number;
}

export interface RectSnapshot {
  tMs: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShiftDelta {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  maxAbs: number;
}

export interface EntryProfile {
  mode: EntryMode;
  labelKey: string;
  actionableAtMs: number | null;
  confirmClickedAtMs: number | null;
  resources: ResourceRow[];
  totalTransferBytes: number;
  fontBytes: number;
  ctaBaseline: RectSnapshot | null;
  ctaBeforeFont: RectSnapshot | null;
  ctaAfterFont: RectSnapshot | null;
  shift: ShiftDelta | null;
}

export interface FontAuditReport {
  lang: Lang;
  marks: Record<string, number>;
  resources: ResourceRow[];
  ctaHistory: RectSnapshot[];
  fallbackFont: { status: string; requestedAtMs: number | null; readyAtMs: number | null; files: string[] };
  detailFont: { status: 'idle' | 'waiting' | 'loading' | 'ready' | 'timeout' | 'skipped-zh'; requestedAtMs: number | null; loadedAtMs: number | null; delayMs: number; files: string[] };
  entries: Record<EntryMode, EntryProfile>;
  landmarkRects: { id: string; before: RectSnapshot | null; after: RectSnapshot | null }[];
  printCalls: number;
  generatedAtMs: number;
}

export interface Receipt {
  id: string;
  createdAtIso: string;
  createdAtMs: number;
  lang: Lang;
  customerName: string;
  customerPhone: string;
  stationName: string;
  stationNameAr: string;
  vehicles: Vehicle[];
  checks: CheckEvent[];
  entryMode: EntryMode;
  totals: { deposit: number; usage: number; grand: number };
  status: ReceiptStatus;
  handover?: HandoverRecord;
  release?: ReleaseRecord;
  seed?: boolean;
  /** 确认时刻的审计快照；完整实时审计见 window.__STATION_AUDIT__ */
  auditSnapshot?: FontAuditReport;
}
