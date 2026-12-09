/**
 * 上一位顾客的本地演示数据：收藏说明与旧任务。
 * - 收藏条目标题与站点帮助页条目同名（如“还车验车快捷指引”），但携带顾客私人备注；
 *   换客清理只删除顾客收藏，帮助页作为站点公共内容始终保留、同名条目仍可打开。
 * - 旧任务的“语音”为 WebAudio 本地合成短音（见 lib/cleansing.playLocalTone），
 *   不加载任何音频文件、不产生外部请求；清理开始即被 stopAllTones 静音。
 */
import type { FavoriteItem, GuestProfile, GuestTask } from '../types';
import { GUEST_FAVORITES_KEY, GUEST_PROFILE_KEY, GUEST_TASKS_KEY } from '../lib/cleansing';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value));
}

/** 顾客资料与核对草稿。 */
export function loadGuestProfile(): GuestProfile {
  return readJson<GuestProfile>(GUEST_PROFILE_KEY, { name: '', phone: '', checks: {} });
}
export function saveGuestProfile(profile: GuestProfile): void {
  writeJson(GUEST_PROFILE_KEY, profile);
}

export function loadFavorites(): FavoriteItem[] {
  return readJson<FavoriteItem[]>(GUEST_FAVORITES_KEY, []);
}
export function saveFavorites(items: FavoriteItem[]): void {
  writeJson(GUEST_FAVORITES_KEY, items);
}

export function loadTasks(): GuestTask[] {
  return readJson<GuestTask[]>(GUEST_TASKS_KEY, []);
}
export function saveTasks(tasks: GuestTask[]): void {
  writeJson(GUEST_TASKS_KEY, tasks);
}

/**
 * 造一份“上一位顾客”的本地数据，供站员换客流程演示与 E2E 断言：
 * 含唯一隐私标记串，清理后该串在任何页面、任何存储中都不可取得。
 */
export function seedPriorGuest(marker: string): { profile: GuestProfile; favorites: FavoriteItem[]; tasks: GuestTask[] } {
  const profile: GuestProfile = {
    name: `上一位顾客·${marker}`,
    phone: '137****9988',
    checks: { 'VH-101__vehicle': { order: 1, atMs: 120.5 } },
  };
  const favorites: FavoriteItem[] = [
    {
      id: 'FAV-1',
      // 与帮助页同名条目
      title: '还车验车快捷指引',
      note: `私人备注 ${marker}：右后保险杠旧划痕已拍照，别再重复登记。`,
      createdAtMs: Date.now() - 1000 * 60 * 12,
    },
    {
      id: 'FAV-2',
      // 与帮助页同名条目
      title: '钥匙柜使用说明',
      note: `私人备注 ${marker}：备用钥匙放在 L-07-12 柜第二层。`,
      createdAtMs: Date.now() - 1000 * 60 * 30,
    },
    {
      id: 'FAV-3',
      title: '我的常租车型',
      note: `私人备注 ${marker}：偏好海湾混动 SUV B，座椅调高两格。`,
      createdAtMs: Date.now() - 1000 * 60 * 46,
    },
  ];
  const tasks: GuestTask[] = [
    {
      id: 'TASK-1',
      title: '旧任务·取车播报',
      transcript: `语音任务文字 ${marker}：请前往 L-12-08 钥匙柜取钥匙，两分钟内有效。`,
      toneHz: 660,
      createdAtMs: Date.now() - 1000 * 60 * 8,
    },
    {
      id: 'TASK-2',
      title: '旧任务·还车提醒',
      transcript: `语音任务文字 ${marker}：请在电量 20% 前还车并上传电量截图。`,
      toneHz: 880,
      createdAtMs: Date.now() - 1000 * 60 * 3,
    },
  ];
  saveGuestProfile(profile);
  saveFavorites(favorites);
  saveTasks(tasks);
  return { profile, favorites, tasks };
}
