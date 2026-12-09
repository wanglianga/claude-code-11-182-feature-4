#!/usr/bin/env node
/**
 * 换客清理双会话验证（Chromium / Playwright）。
 *
 * 复现题目条件：
 * - 站员给车机换客，保留五项已批准基础设置，下一位看不到上一位的收藏说明、听不见旧任务；
 * - 清理期间冷开新页面（第二个会话），旧页面也可能从 bfcache/缓存恢复；
 * - 两个会话同时满足：五项设置保留、帮助页（含同名条目）可用、旧客内容不可取得；
 * - 清理开始到可启用 ≤ 1.2s；核验缓存、前后台恢复与真实页面内容；
 * - 不触发未经许可行为（打印/下载/通知）与任何外部请求。
 *
 * 运行：node scripts/verify-cleansing.mjs（需先 npm run build；或 BASE_URL 复用服务）。
 * 产物：reports/cleansing-report.json|md、截图。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_DIR = path.join(ROOT, 'reports');
mkdirSync(REPORT_DIR, { recursive: true });

const VIEWPORT = { width: 390, height: 844 };
const BUDGET_MS = 1200;
const MARKER = 'PRIV-OLD-GUEST-7f3a9c21';
const MARKER2 = 'PRIV-OLD-GUEST-2nd-51bd88e0';

const checks = [];
const artifacts = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: !!pass, detail: String(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function artifact(file) {
  const p = path.join(REPORT_DIR, file);
  artifacts.push({ file, exists: existsSync(p), bytes: existsSync(p) ? statSync(p).size : 0 });
}

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    /* fall through to global */
  }
  const globalPw = '/opt/node-22/lib/node_modules/playwright/index.mjs';
  if (existsSync(globalPw)) return import(globalPw);
  throw new Error('找不到 playwright：请在项目内 npm i -D playwright，或使用预装全局 playwright@1.65.1');
}

function findChromiumExecutable() {
  if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) return process.env.CHROMIUM_EXECUTABLE;
  const home = process.env.HOME || '/home/node';
  const base = path.join(home, '.cache', 'ms-playwright');
  if (existsSync(base)) {
    const shells = readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
    for (const d of shells) {
      for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
        const p = path.join(base, d, rel);
        if (existsSync(p)) return p;
      }
    }
  }
  return undefined;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const port = Number(process.env.VERIFY_PORT || 8098);
    const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[server-err] ${d}`));
    const deadline = Date.now() + 20000;
    const tick = async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`);
        if (r.ok) return resolve({ child, base: `http://127.0.0.1:${port}` });
      } catch {
        /* not up yet */
      }
      if (Date.now() > deadline) return reject(new Error('server did not start'));
      setTimeout(tick, 200);
    };
    tick();
  });
}

const GUEST_KEYS = {
  profile: 'station-guest-profile-v1',
  favorites: 'station-guest-favorites-v1',
  tasks: 'station-guest-tasks-v1',
  settings: 'station-base-settings-v1',
  state: 'car-station-state-v1',
  session: 'station-session-v1',
  cleansing: 'station-cleansing-v1',
  generation: 'station-guest-generation-v1',
};

/** 在页面内写入“上一位顾客”数据（与 src/data/guest.ts seedPriorGuest 同构）。 */
async function seedPriorGuest(page, marker) {
  await page.evaluate(
    ({ m, keys }) => {
      const now = Date.now();
      localStorage.setItem(
        keys.profile,
        JSON.stringify({ name: `上一位顾客·${m}`, phone: '137****9988', checks: { 'VH-101__vehicle': { order: 1, atMs: 120.5 } } }),
      );
      localStorage.setItem(
        keys.favorites,
        JSON.stringify([
          { id: 'FAV-1', title: '还车验车快捷指引', note: `私人备注 ${m}：右后保险杠旧划痕已拍照。`, createdAtMs: now - 720000 },
          { id: 'FAV-2', title: '钥匙柜使用说明', note: `私人备注 ${m}：备用钥匙在 L-07-12 柜第二层。`, createdAtMs: now - 1800000 },
          { id: 'FAV-3', title: '我的常租车型', note: `私人备注 ${m}：偏好海湾混动 SUV B。`, createdAtMs: now - 2760000 },
        ]),
      );
      localStorage.setItem(
        keys.tasks,
        JSON.stringify([
          { id: 'TASK-1', title: '旧任务·取车播报', transcript: `语音任务文字 ${m}：请前往 L-12-08 钥匙柜取钥匙。`, toneHz: 660, createdAtMs: now - 480000 },
          { id: 'TASK-2', title: '旧任务·还车提醒', transcript: `语音任务文字 ${m}：请在电量 20% 前还车。`, toneHz: 880, createdAtMs: now - 180000 },
        ]),
      );
      // 旧回执中也带标记，验证业务数据被整体清除
      const prior = JSON.parse(localStorage.getItem(keys.state) || '[]');
      prior.unshift({ id: 'RCP-PRIV-0001', customerName: `隐私回执·${m}`, status: 'confirmed' });
      localStorage.setItem(keys.state, JSON.stringify(prior));
      sessionStorage.setItem('prior-session-marker', m);
    },
    { m: marker, keys: GUEST_KEYS },
  );
}

const storageSnapshot = (page) =>
  page.evaluate((keys) => {
    const dump = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      dump[k] = localStorage.getItem(k);
    }
    return {
      settings: JSON.parse(localStorage.getItem(keys.settings) || 'null'),
      guestProfile: localStorage.getItem(keys.profile),
      guestFavorites: localStorage.getItem(keys.favorites),
      guestTasks: localStorage.getItem(keys.tasks),
      receipts: localStorage.getItem(keys.state),
      session: localStorage.getItem(keys.session),
      cleansing: localStorage.getItem(keys.cleansing),
      generation: Number(localStorage.getItem(keys.generation) || '0'),
      allKeys: Object.keys(dump),
      dump,
    };
  }, GUEST_KEYS);

const storageHasMarker = (snap, marker) =>
  Object.values(snap.dump).some((v) => typeof v === 'string' && v.includes(marker));

async function main() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html')) && !process.env.BASE_URL) {
    console.error('dist 不存在，请先运行 npm run build');
    process.exit(2);
  }
  const pw = await loadPlaywright();
  const executable = findChromiumExecutable();
  console.log(`Playwright: ${pw.chromium ? 'loaded' : '?'}; Chromium: ${executable || 'playwright 默认解析'}`);
  const browser = await pw.chromium.launch({
    executablePath: executable,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter', '--disable-breakpad', '--force-color-profile=srgb'],
  });

  let serverInfo = null;
  let base = process.env.BASE_URL;
  if (!base) {
    serverInfo = await startServer();
    base = serverInfo.base;
    console.log(`验证服务器已启动: ${base}`);
  } else {
    console.log(`复用外部 BASE_URL=${base}`);
  }
  const origin = new URL(base).origin;

  // 同一浏览器上下文 = 同一台车机（共享 localStorage / Cache / 会话存储）
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'zh-CN' });
  // 记录应用是否主动请求过通知权限/构造过通知（无头浏览器默认 denied 不等于发起过请求）
  await context.addInitScript(() => {
    window.__notifRequests = [];
    window.__notifConstructed = 0;
    window.__pageshowEvents = [];
    window.addEventListener('pageshow', (e) => {
      window.__pageshowEvents.push({ persisted: e.persisted, t: Math.round(performance.now()) });
    });
    if (window.Notification) {
      const Orig = window.Notification;
      const Proxied = new Proxy(Orig, {
        construct(target, args) {
          window.__notifConstructed += 1;
          return new target(...args);
        },
        get(target, prop, receiver) {
          if (prop === 'requestPermission') {
            return function (...args) {
              window.__notifRequests.push(String(performance.now()));
              return target.requestPermission.apply(target, args);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      window.Notification = Proxied;
    }
  });
  const requests = [];
  const pageErrors = [];
  const downloads = [];
  context.on('page', (p) => {
    p.on('download', (d) => downloads.push(d.url()));
  });
  context.on('request', (req) => requests.push({ url: req.url(), type: req.resourceType(), method: req.method() }));
  context.on('pageerror', (e) => pageErrors.push(e.message));

  const summary = {
    generatedAt: new Date().toISOString(),
    task: '换客清理双会话验证',
    origin,
    viewport: VIEWPORT,
    budgetMs: BUDGET_MS,
    checks,
    artifacts,
    timings: {},
  };

  /* ============ 会话一（旧页面）：造数据 + 调整五项设置 ============ */
  const oldPage = await context.newPage();
  await oldPage.goto(`${base}/?lang=zh`, { waitUntil: 'load', timeout: 30000 });
  await oldPage.waitForSelector('[data-testid="confirm-entry"]', { timeout: 15000 });

  // 五项基础设置调成可辨识的组合
  await oldPage.click('[data-testid="setting-entry-detail"]');
  await oldPage.check('[data-testid="setting-sound"] input');
  await oldPage.check('[data-testid="setting-motion"] input');
  await oldPage.check('[data-testid="setting-contrast"] input');
  await oldPage.click('[data-testid="lang-toggle-ar"]');
  await oldPage.waitForTimeout(150);
  const settingsBefore = (await storageSnapshot(oldPage)).settings;
  check(
    '准备：五项基础设置已设置为可辨识组合',
    settingsBefore &&
      settingsBefore.lang === 'ar' &&
      settingsBefore.entryMode === 'detail' &&
      settingsBefore.soundCue === true &&
      settingsBefore.reduceMotion === true &&
      settingsBefore.highContrast === true,
    JSON.stringify(settingsBefore),
  );

  await seedPriorGuest(oldPage, MARKER);
  await oldPage.reload({ waitUntil: 'load' });
  await oldPage.waitForSelector('[data-testid="guest-space"]', { timeout: 15000 });
  const oldBody = await oldPage.locator('body').innerText();
  check('准备：旧页面可见上一位顾客收藏说明与旧任务（含隐私标记）', oldBody.includes(MARKER), `marker in body=${oldBody.includes(MARKER)}`);
  check('准备：收藏含与帮助页同名条目', await oldPage.locator('[data-same-name="true"]').count() >= 2);

  // 帮助页建立真实本地缓存，并核验同名条目/表格/站内链接
  await oldPage.goto(`${base}/help.html`, { waitUntil: 'load' });
  await oldPage.waitForSelector('[data-testid="help-page"]', { timeout: 15000 });
  await oldPage.waitForFunction(async () => (await caches.keys()).includes('station-help-v1'), null, { timeout: 8000 });
  check(
    '准备：帮助页含表格、正常文字、站内锚点链接与同名条目',
    (await oldPage.locator('[data-testid="help-table"] tr').count()) >= 4 &&
      (await oldPage.locator('#article-1').count()) === 1 &&
      (await oldPage.locator('[data-testid="help-samename-return"]').count()) === 1,
  );
  const cacheNamesBefore = await oldPage.evaluate(() => caches.keys());
  check('准备：本机 Cache API 已缓存帮助页', cacheNamesBefore.includes('station-help-v1'), JSON.stringify(cacheNamesBefore));

  await oldPage.goto(`${base}/?lang=ar`, { waitUntil: 'load' });
  await oldPage.waitForSelector('[data-testid="guest-space"]');

  // 旧任务本地语音真实播放，随后清理必须立即静音
  await oldPage.click('[data-testid="task-play-TASK-1"]');
  await oldPage.waitForFunction(() => window.__STATION_CLEANSING__?.isAudioActive() === true, null, { timeout: 5000 });
  check('准备：旧任务本地提示音正在播放（WebAudio，零网络音频）', true);

  /* ============ 站员发起清理（二次确认前不得清除任何内容） ============ */
  await oldPage.click('[data-testid="nav-cleanse"]');
  await oldPage.waitForSelector('[data-testid="cleanse-confirm-modal"]');
  const snapAtModal = await storageSnapshot(oldPage);
  check('确认前：弹窗打开但顾客数据尚未清除（未经许可不执行）', !!snapAtModal.guestFavorites && snapAtModal.guestFavorites.includes(MARKER));

  const tClick = Date.now();
  await oldPage.click('[data-testid="cleanse-confirm-start"]');

  /* ============ 会话二（新页面）：清理期间冷开 ============ */
  const newPage = await context.newPage();
  await newPage.goto(`${base}/?lang=ar`, { waitUntil: 'load', timeout: 15000 });
  const gateSeen = await newPage.waitForSelector('[data-testid="cleanse-gate"]', { timeout: 5000 }).then(() => true).catch(() => false);
  const tGate = Date.now();
  check('清理期间冷开新页面：立即停在换客启用门（无顾客工作台）', gateSeen);
  const newConfirmVisible = await newPage.locator('[data-testid="confirm-entry"]').count();
  check('清理期间新页面不可进入顾客核对流程', newConfirmVisible === 0);

  // 旧页面经 storage 事件同步进入同一启用门
  await oldPage.waitForSelector('[data-testid="cleanse-gate"]', { timeout: 5000 });
  const oldMarkerInDom = (await oldPage.locator('body').innerText()).includes(MARKER);
  check('旧页面实时进入清理门且旧客内容从 DOM 消失', !oldMarkerInDom);

  // 等待可启用并读取清理报告
  await newPage.waitForSelector('[data-testid="cleanse-activate"]', { timeout: 5000 });
  const report = await newPage.evaluate(() => window.__STATION_CLEANSING__?.getLastReport());
  const tReady = Date.now();
  summary.timings = {
    clickToGateWallMs: tGate - tClick,
    clickToReadyWallMs: tReady - tClick,
    reportedDurationMs: report?.durationMs ?? null,
    steps: report?.steps ?? [],
  };
  check('清理到可启用耗时 ≤ 1200ms（模块实测）', typeof report?.durationMs === 'number' && report.durationMs <= BUDGET_MS, `durationMs=${report?.durationMs}`);
  check('清理到可启用耗时 ≤ 1200ms（端到端挂钟）', tReady - tClick <= BUDGET_MS + 200, `wall=${tReady - tClick}ms（含浏览器事件开销，预算+200ms 容差）`);
  check('清理六步全部完成', report?.steps?.length === 6, report?.steps?.map((s) => s.key).join(' → '));

  // 语音已被第一步静音
  const audioStillActive = await oldPage.evaluate(() => window.__STATION_CLEANSING__?.isAudioActive());
  check('旧任务本地语音在清理第一步即停止', audioStillActive === false, `audioActive=${audioStillActive}`);

  /* ============ 两个会话同时核验：设置保留 / 旧客不可得 / 缓存清空 ============ */
  for (const [label, page] of [['旧页面', oldPage], ['新页面', newPage]]) {
    const snap = await storageSnapshot(page);
    check(`${label}：五项基础设置原样保留`, JSON.stringify(snap.settings) === JSON.stringify(settingsBefore), `settings=${JSON.stringify(snap.settings)}`);
    check(`${label}：顾客资料/收藏/旧任务存储键已清除`, snap.guestProfile === null && snap.guestFavorites === null && snap.guestTasks === null);
    check(`${label}：旧回执与站员登录态已清除`, snap.receipts === null && snap.session === null);
    check(`${label}：全部 localStorage 值中找不到旧客隐私标记`, !storageHasMarker(snap, MARKER));
    const sessionLen = await page.evaluate(() => sessionStorage.length);
    check(`${label}：sessionStorage 已清空`, sessionLen === 0, `length=${sessionLen}`);
    const cacheNames = await page.evaluate(() => caches.keys());
    check(`${label}：Cache API 缓存已清除`, cacheNames.length === 0, JSON.stringify(cacheNames));
    const bodyText = await page.locator('body').innerText();
    check(`${label}：渲染内容中找不到旧客隐私标记`, !bodyText.includes(MARKER));
  }

  // 清理门展示保留的五项设置与已清除清单
  check(
    '启用门展示保留的五项设置',
    (await newPage.locator('[data-testid^="retained-"]').count()) === 5,
  );
  check(
    '启用门展示被清除的存储键（含顾客三键与回执键）',
    (await newPage.locator('[data-testid="purged-key"]').allTextContents()).includes(GUEST_KEYS.favorites) &&
      (await newPage.locator('[data-testid="purged-key"]').allTextContents()).includes(GUEST_KEYS.tasks) &&
      (await newPage.locator('[data-testid="purged-key"]').allTextContents()).includes(GUEST_KEYS.state),
  );

  // 清理期间帮助页仍可用（第三个标签页冷开帮助页），且同名条目真实存在
  const helpPage = await context.newPage();
  await helpPage.goto(`${base}/help.html`, { waitUntil: 'load' });
  await helpPage.waitForSelector('[data-testid="help-page"]');
  const helpText = await helpPage.locator('body').innerText();
  check('清理期间帮助页可冷开且内容真实', helpText.includes('还车验车快捷指引') && helpText.includes('押金与使用费速查'));
  check('帮助页同名条目仍可取得（顾客收藏已删、公共条目保留）', (await helpPage.locator('[data-testid="help-samename-cabinet"]').count()) === 1);
  await helpPage.screenshot({ path: path.join(REPORT_DIR, 'cleanse-help-during.png') });
  artifact('cleanse-help-during.png');
  await helpPage.close();

  await newPage.screenshot({ path: path.join(REPORT_DIR, 'cleanse-gate-ready.png') });
  artifact('cleanse-gate-ready.png');

  /* ============ 站员启用下一位顾客 ============ */
  await newPage.click('[data-testid="cleanse-activate"]');
  await newPage.waitForSelector('[data-testid="confirm-entry"]', { timeout: 8000 });
  const afterActivate = await storageSnapshot(newPage);
  check('启用后进入干净顾客工作台（清理态键已移除）', afterActivate.cleansing === null);
  check('启用后五项设置仍然保留', JSON.stringify(afterActivate.settings) === JSON.stringify(settingsBefore));
  check(
    '启用后新页面无顾客收藏/旧任务（仅空态演示入口，无旧客内容）',
    (await newPage.locator('[data-testid="guest-favorites"], [data-testid="guest-tasks"]').count()) === 0 &&
      (await newPage.locator('[data-testid="guest-demo-seed"]').count()) === 1,
  );
  check('启用后界面语言保持阿语 RTL', (await newPage.evaluate(() => document.documentElement.dir)) === 'rtl');
  check(
    '启用后默认办理入口保持 detail（五项设置之入口模式）',
    (await newPage.getAttribute('[data-testid="entry-mode-detail"]', 'aria-pressed')) === 'true',
  );

  // 启用后刷新：状态连续、依旧干净
  await newPage.reload({ waitUntil: 'load' });
  await newPage.waitForSelector('[data-testid="confirm-entry"]');
  const afterRefresh = await storageSnapshot(newPage);
  check('启用后刷新：五项设置保持', JSON.stringify(afterRefresh.settings) === JSON.stringify(settingsBefore));
  check('启用后刷新：旧客标记仍不可得', !storageHasMarker(afterRefresh, MARKER));
  check('启用后刷新：无顾客收藏/旧任务', (await newPage.locator('[data-testid="guest-favorites"], [data-testid="guest-tasks"]').count()) === 0);

  // 旧页面重开（模拟从缓存/历史恢复后重新加载）：得到的是干净新会话
  await oldPage.goto(`${base}/?lang=ar`, { waitUntil: 'load' });
  const reopenSnap = await storageSnapshot(oldPage);
  check('旧页面重开：进入干净会话且旧客标记不可得', !storageHasMarker(reopenSnap, MARKER) && reopenSnap.guestFavorites === null);
  check('旧页面重开：五项设置保持', JSON.stringify(reopenSnap.settings) === JSON.stringify(settingsBefore));

  /* ============ 第二轮：bfcache / 前后台恢复核验 ============ */
  await seedPriorGuest(newPage, MARKER2);
  // oldPage 进入应用再跳到帮助页，使其应用文档可被 bfcache 缓存
  await oldPage.goto(`${base}/?lang=ar`, { waitUntil: 'load' });
  await oldPage.waitForSelector('[data-testid="confirm-entry"]');
  await oldPage.goto(`${base}/help.html`, { waitUntil: 'load' });
  await oldPage.waitForSelector('[data-testid="help-page"]');

  // 新页面发起第二轮清理并启用；oldPage 此时在后台
  await newPage.goto(`${base}/?lang=ar`, { waitUntil: 'load' });
  await newPage.click('[data-testid="nav-cleanse"]');
  await newPage.waitForSelector('[data-testid="cleanse-confirm-modal"]');
  await newPage.click('[data-testid="cleanse-confirm-start"]');
  await newPage.waitForSelector('[data-testid="cleanse-activate"]', { timeout: 5000 });
  const report2 = await newPage.evaluate(() => window.__STATION_CLEANSING__?.getLastReport());
  check('第二轮清理耗时 ≤ 1200ms', typeof report2?.durationMs === 'number' && report2.durationMs <= BUDGET_MS, `durationMs=${report2?.durationMs}`);
  await newPage.click('[data-testid="cleanse-activate"]');
  await newPage.waitForSelector('[data-testid="confirm-entry"]');

  // 旧标签页从历史返回（可能命中 bfcache），无论如何旧客内容都不得恢复
  await oldPage.goBack({ waitUntil: 'load' }).catch(() => {});
  await oldPage.waitForTimeout(300);
  const oldBody2 = await oldPage.locator('body').innerText();
  const navType = await oldPage.evaluate(() => performance.getEntriesByType('navigation')[0]?.type ?? 'unknown');
  const pageshowEvents = await oldPage.evaluate(() => window.__pageshowEvents ?? []);
  const bfcacheHit = pageshowEvents.some((e) => e.persisted === true);
  const staleVisible = await oldPage.locator('[data-testid="cleanse-stale"]').count();
  check(`前后台/历史恢复后旧客内容不可得（navigation=${navType}, bfcache=${bfcacheHit}, staleScreen=${staleVisible}）`, !oldBody2.includes(MARKER2) && !oldBody2.includes(MARKER));
  if (bfcacheHit) {
    check('bfcache 恢复命中顾客纪元变化：显示封存屏', staleVisible === 1);
  }
  if (staleVisible) {
    check('恢复后显示封存屏且不可查看旧内容', true);
    await oldPage.click('[data-testid="cleanse-stale-reload"]');
    await oldPage.waitForSelector('[data-testid="confirm-entry"]');
    check('封存屏重载后进入干净工作台', (await oldPage.locator('[data-testid="guest-favorites"], [data-testid="guest-tasks"]').count()) === 0);
  } else {
    check('历史恢复未命中 bfcache（整页重载）：内容同样干净', !oldBody2.includes(MARKER2));
  }

  // 确定性验证 bfcache 恢复处理：模拟旧文档被冻结后以 persisted pageshow 恢复，
  // 且期间另一页面已完成清理+启用（纪元推进、清理态键已移除）。
  const bfPage = await context.newPage();
  await bfPage.goto(`${base}/?lang=ar`, { waitUntil: 'load' });
  await bfPage.waitForSelector('[data-testid="confirm-entry"]');
  await newPage.evaluate(() => {
    const g = Number(localStorage.getItem('station-guest-generation-v1') || '0') + 1;
    localStorage.setItem('station-guest-generation-v1', String(g));
    localStorage.removeItem('station-cleansing-v1');
  });
  await bfPage.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await bfPage.waitForTimeout(200);
  const bfStale = await bfPage.locator('[data-testid="cleanse-stale"]').count();
  check('模拟 bfcache 恢复且纪元已变：旧文档显示封存屏', bfStale === 1);
  const bfBody = await bfPage.locator('body').innerText();
  check('封存屏不泄露任何旧客标记', !bfBody.includes(MARKER) && !bfBody.includes(MARKER2));
  await bfPage.screenshot({ path: path.join(REPORT_DIR, 'cleanse-stale-bfcache.png') });
  artifact('cleanse-stale-bfcache.png');
  await bfPage.close();

  // 第二轮清理后、重开帮助页前：缓存必须仍为空（应用页不会自行重建缓存）
  const cacheEmptyFinal = await newPage.evaluate(() => caches.keys());
  check('两轮清理后缓存为空（应用页不重建任何缓存）', cacheEmptyFinal.length === 0, JSON.stringify(cacheEmptyFinal));

  // 帮助页在两轮清理后仍真实可用，同名条目还在；其公共缓存由帮助页自行重建
  await oldPage.goto(`${base}/help.html`, { waitUntil: 'load' });
  const helpFinal = await oldPage.locator('body').innerText();
  check('两轮清理后帮助页同名条目仍可用', helpFinal.includes('还车验车快捷指引') && helpFinal.includes('钥匙柜使用说明'));
  await oldPage.waitForFunction(async () => (await caches.keys()).includes('station-help-v1'), null, { timeout: 8000 });
  const cacheFinal = await oldPage.evaluate(async () => {
    const names = await caches.keys();
    const helpCache = await caches.open('station-help-v1');
    const keys = await helpCache.keys();
    const bodies = await Promise.all(keys.map((r) => r.clone().text().catch(() => '')));
    return { names, cachedUrls: keys.map((r) => r.url), leakedMarker: bodies.some((b) => b.includes('PRIV-OLD-GUEST')) };
  });
  check(
    '帮助页重建的仅为公共帮助缓存且不含任何旧客标记',
    cacheFinal.names.length === 1 && cacheFinal.names[0] === 'station-help-v1' && cacheFinal.leakedMarker === false,
    JSON.stringify({ names: cacheFinal.names, urls: cacheFinal.cachedUrls }),
  );
  await oldPage.screenshot({ path: path.join(REPORT_DIR, 'cleanse-help-final.png') });
  artifact('cleanse-help-final.png');

  /* ============ 无外部请求 / 无未经许可行为 ============ */
  const external = requests.filter((r) => {
    try {
      return new URL(r.url).origin !== origin && !r.url.startsWith('data:') && !r.url.startsWith('blob:');
    } catch {
      return true;
    }
  });
  check('全程无外部请求（仅同源本地资源）', external.length === 0, external.map((r) => r.url).join(', ') || '仅同源请求');
  check('全程无页面运行时错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
  const printCalls = await newPage.evaluate(() => window.__STATION_AUDIT__?.printCalls ?? window.__printCalls ?? 0);
  check('清理未触发任何打印行为', printCalls === 0, `printCalls=${printCalls}`);
  check('清理未触发任何下载', downloads.length === 0, JSON.stringify(downloads));
  const notifTracking = await newPage.evaluate(() => ({
    requests: window.__notifRequests?.length ?? 0,
    constructed: window.__notifConstructed ?? 0,
    permission: window.Notification ? Notification.permission : 'unsupported',
  }));
  check(
    '未请求通知权限、未弹出任何通知（无未经许可行为）',
    notifTracking.requests === 0 && notifTracking.constructed === 0,
    JSON.stringify(notifTracking),
  );

  // 最终全存储扫描：两个标记在任何页面、任何存储中均不可得
  for (const [label, page] of [['旧页面', oldPage], ['新页面', newPage]]) {
    const snap = await storageSnapshot(page);
    const body = await page.locator('body').innerText();
    check(`${label}：最终扫描无任何旧客标记`, !storageHasMarker(snap, MARKER) && !storageHasMarker(snap, MARKER2) && !body.includes(MARKER) && !body.includes(MARKER2));
    check(`${label}：五项设置最终保持`, JSON.stringify(snap.settings) === JSON.stringify(settingsBefore));
  }

  await context.close();
  await browser.close().catch(() => {});
  if (serverInfo) serverInfo.child.kill('SIGTERM');

  const failed = checks.filter((c) => !c.pass);
  summary.pass = failed.length === 0;
  summary.failedCount = failed.length;
  writeFileSync(path.join(REPORT_DIR, 'cleansing-report.json'), JSON.stringify(summary, null, 2));

  const md = [];
  md.push('# 换客清理双会话验证报告');
  md.push('');
  md.push(`- 生成时间：${summary.generatedAt}`);
  md.push(`- 目标：清理期间冷开新页面 + 旧页面 bfcache/缓存恢复，两会话同时满足设置保留/帮助可用/旧客不可得`);
  md.push(`- 耗时预算：清理开始 → 可启用 ≤ ${BUDGET_MS}ms`);
  md.push(`- 实测耗时：模块 ${summary.timings.reportedDurationMs}ms；端到端挂钟 ${summary.timings.clickToReadyWallMs}ms`);
  md.push(`- 结论：**${summary.pass ? '全部通过 ✅' : `存在 ${failed.length} 项失败 ❌`}**`);
  md.push('');
  md.push('## 检查项');
  md.push('');
  for (const c of checks) md.push(`- [${c.pass ? 'x' : ' '}] ${c.name}${c.detail ? ` — \`${c.detail}\`` : ''}`);
  md.push('');
  writeFileSync(path.join(REPORT_DIR, 'cleansing-report.md'), md.join('\n'));

  console.log(`\n报告已写入 reports/cleansing-report.json / .md`);
  console.log(summary.pass ? 'ALL_CLEANSING_CHECKS_PASS' : `CLEANSING_HAS_FAILURES: ${failed.length}`);
  process.exit(summary.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
