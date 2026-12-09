# 共享车辆取还车工作台 · محطة السيارات المشتركة

面向共享车辆站点的**中文 / 阿拉伯语（RTL）取还车工作台**，使用 **React 18 + TypeScript + Vite 6** 交付，纯前端、可重建、可容器化一键启动。

业务闭环：

1. **顾客核对（手机端 390×844）**：在手机上逐项核对两辆车的**车辆编号、钥匙柜号、押金、使用费**（两车费用并列），支持按 A/B 交错顺序核对；选择字体入口后生成**核对确认单**并打印，交给站员。
2. **站员交接**：凭回执编号选择顾客确认单，登记每辆车的**钥匙交付、钥匙标签、五项车况检查（正常/异常/不适用）与损伤备注**。
3. **调度员放行**：复核金额与车况记录，填写闸口与备注后**放行**或**驳回**。
4. **站员换客清理（本地模拟）**：上一位顾客办理结束后，站员在车机顶栏发起「换客清理」，**保留五项已批准基础设置**（界面语言、默认办理入口、操作提示音、减弱动态效果、高对比显示），清除上一位顾客的**资料、收藏说明、旧任务（含本地语音提示）、回执与登录态、sessionStorage 与 Cache API 缓存**；清理期间冷开的新页面停在「新客启用门」，完成后由站员**启用下一位顾客**。旧页面经 bfcache/前后台恢复时按顾客纪元封存，旧客内容不可取得。

数据保存在浏览器 `localStorage`（含两条种子演示回执），无需后端与数据库。

### 换客清理与站点帮助页（本次新增）

- **五项保留设置**：见顾客页「车机基础设置」卡片与 `src/lib/cleansing.ts` 的白名单 `KEEP_KEYS`；清理只删白名单之外的存储键。
- **顾客内容**：`src/data/guest.ts` 造的收藏说明与旧任务。收藏条目标题与帮助页**同名**（如「还车验车快捷指引」，带 ★ 标记）但携带私人备注；旧任务语音用 **WebAudio 本地合成**（`playLocalTone`），不加载任何音频文件、不发外部请求，清理第一步即 `stopAllTones` 静音。
- **站点帮助页** `public/help.html`（构建后为 `/help.html`）：纯本地静态页，含正常段落文字、表格、站内锚点/页面链接与三个同名条目；清理全程可访问。页面会把自身写入同源 Cache API，用于验证「缓存被清除、真实页面仍可重新取得」。
- **双会话安全**：清理状态写入 `station-cleansing-v1`，顾客纪元写入 `station-guest-generation-v1`；同机多标签页通过 `storage` 事件 + 自定义事件同步，bfcache 恢复（`pageshow.persisted`）与前后台切换（`visibilitychange`）都会复核纪元，旧文档显示封存屏且只能重载。
- 自动化钩子 `window.__STATION_CLEANSING__` 暴露状态、纪元、清理报告与音频状态，供 E2E 读取。

---

## 技术栈

- React 18 + TypeScript（strict）+ Vite 6（生产构建单包，JS gzip ≈ 68 KB、CSS gzip ≈ 5.4 KB）
- 零运行时 UI/路由依赖：视图状态机 + Context + `localStorage`
- 阿拉伯字体自托管（`public/fonts/`，woff2）：
  - 备用字体 **Noto Sans Arabic**（400/700，阿拉伯文子集，覆盖页面全部 46 个阿语字符）
  - 细节字体 **Noto Kufi Arabic**（400/700，晚到加载；字体 cmap 含 1030 个当前页未使用的阿拉伯区块字符）
- 验证：Node + Playwright（复用环境预装 `playwright@1.65.1` 与缓存的 Chromium 1255 headless-shell），CDP 模拟 390×844 / 3 Mbps / 120 ms RTT 冷开
- 容器：多阶段 `Dockerfile`（node:22-alpine 构建 + 运行）+ `docker-compose.yml`

## 目录结构

```
.
├── index.html                 # 首帧前确定 lang/dir（?lang= 优先），防 RTL 闪烁
├── vite.config.ts
├── tsconfig.json
├── server.mjs                 # 零依赖生产静态服务器（gzip/MIME/健康检查/SPA 回退），容器 CMD
├── Dockerfile / docker-compose.yml / .dockerignore
├── .npmrc                     # npmmirror 镜像源
├── public/
│   ├── favicon.svg
│   ├── help.html              # 站点帮助页（文字/表格/站内链接/同名条目，纯本地无外部资源）
│   └── fonts/                 # 4 个自托管阿拉伯 woff2（备用×2、细节×2）
├── scripts/
│   ├── verify.mjs             # 冷启动性能 + 双语 + 全链路 + 字体/布局审计 E2E
│   ├── verify-cleansing.mjs   # 换客清理双会话 E2E（冷开新页面/bfcache 恢复/缓存/同名条目）
│   └── font-audit.py          # 字体 cmap 覆盖与“页外字符”证据（fontTools）
├── reports/                   # 验证产物（报告 JSON/MD、回执 JSON/PDF、截图、字体覆盖 JSON）
└── src/
    ├── main.tsx / App.tsx / styles.css
    ├── types.ts
    ├── i18n/strings.ts        # 中阿词典、车况/字段元数据
    ├── data/seed.ts           # 两辆车数据、测试账号、种子回执
    ├── data/guest.ts          # 上一位顾客的收藏说明/旧任务演示数据（换客时清除）
    ├── state/store.tsx        # Lang/Session/Store/Cleansing 四个 Provider 与工作流状态机
    ├── lib/audit.ts           # ResourceTiming 资源量 + CTA 矩形采样 + 双入口审计报告
    ├── lib/cleansing.ts       # 五项设置白名单、换客清理编排、纪元、bfcache/前后台桥接、本地语音
    ├── lib/fonts.ts           # 备用字体即时加载 / 细节字体延迟调度与等待
    ├── components/            # Header、ReceiptSheet、StatusBadge、SettingsPanel、GuestSpace、CleansingFlow
    └── pages/                 # CustomerPage、LoginPage、StaffPage、DispatcherPage
```

## 本地启动

运行时使用容器内预装的 Node 22（`/opt/node-22/bin/node`，PATH 已指向）。

### 方式 A：开发模式（热更新）

```bash
npm install            # 已配置 registry=https://registry.npmmirror.com
npm run dev            # http://0.0.0.0:5173 ，手机尺寸建议用浏览器设备模拟 390×844
```

### 方式 B：生产构建 + 静态服务器（与容器内运行方式一致）

```bash
npm run build          # tsc --noEmit && vite build，产物在 dist/
npm start              # 等价于 node server.mjs，监听 http://0.0.0.0:8080
# 或：npm run preview （Vite 预览，端口 4173）
```

`server.mjs` 提供 gzip 压缩、正确 MIME、哈希资源不可变缓存、`/health` 健康检查与 SPA 回退。

### 方式 C：Docker Compose 一键启动（推荐交付方式）

```bash
docker compose up --build -d
# 打开 http://localhost:8080
docker compose logs -f
docker compose down
```

> 说明：本交付沙箱内没有 docker CLI / daemon，因此未在沙箱内实际构建镜像；但镜像的启动命令就是上面已实测通过的 `node server.mjs`（`npm run build && node server.mjs` 已由验证脚本完整跑通）。Dockerfile 使用 `node:22-alpine` 多阶段构建，`docker compose` 已配置 8080 端口映射与 healthcheck。

## 测试账号

顾客核对端**无需登录**，打开即为顾客工作台（可直接访问 `/?lang=zh` 或 `/?lang=ar` 预置语言）。
站员 / 调度员通过右上角「站员 / 调度员入口」登录，也可使用登录页的一键登录按钮：

| 角色 | 账号 | 密码 | 显示名 | 工作台 |
| --- | --- | --- | --- | --- |
| 站员 | `staff01` | `staff1234` | 站员 · 王磊 | 交钥匙 + 车况登记 |
| 调度员 | `dispatch01` | `disp1234` | 调度员 · 陈屿 | 复核 + 放行/驳回 |

登录为前端演示鉴权（账号表见 `src/data/seed.ts`），会话与业务数据均持久化在 localStorage。

## 验证方式与实测结论

### 一键自动化验证

```bash
npm run verify         # 先 npm run build，再运行 scripts/verify.mjs
```

脚本会自动在 `127.0.0.1:8099` 拉起 `server.mjs`（也可用 `BASE_URL=http://127.0.0.1:8080` 复用已启动服务），并：

- 启动 **Chromium 1255（chrome-headless-shell）**，视口 **390×844**；
- 通过 CDP `Network.emulateNetworkConditions` 施加 **3 Mbps（375000 B/s）+ 120 ms 延迟**，每场景全新上下文并禁用缓存（冷开）；
- 跑三个场景：**中文**、**阿语·入口一（备用字形即办）**、**阿语·入口二（等待细节字体）**；
- 每个阿语场景按固定交错序列点击 8 个核对项（A车车辆 → B车柜号 → A车押金 → B车使用费 → …，顺序为 `ABABABAB`），生成回执、触发打印、导出 PDF，并继续走通「站员交接 → 调度放行」全链路；中文场景同样走完整链路；
- 断言时序阈值、字体请求、金额、核对顺序、CTA 位移、资源字节、布局矩形、状态流转与页面运行时错误；
- 产出：
  - `reports/verification-report.json` / `verification-report.md`（逐项 PASS/FAIL 与指标表）
  - `reports/receipt-zh.json/.pdf`、`reports/receipt-ar-fallback.json/.pdf`、`reports/receipt-ar-detail.json/.pdf`
  - 各场景顾客页、回执顶部/审计区、站员、调度截图，以及 `reports/font-coverage.json`

> 脚本优先使用项目内 `playwright`，缺失时回退到环境预装的 `/opt/node-22/lib/node_modules/playwright`，并自动发现 `~/.cache/ms-playwright` 下的 `chrome-headless-shell-*`。本机若另装 Playwright，可 `npm i -D playwright` 后 `npx playwright install chromium`。

### 换客清理双会话验证

```bash
npm run build                 # 先构建（脚本不自动构建）
npm run verify:cleansing      # 或 node scripts/verify-cleansing.mjs
# 一次跑两套：npm run verify:all
```

脚本在同一浏览器上下文（同一台车机，共享 localStorage/Cache）内开两个标签页，复现题目时序：

1. 旧页面调五项设置为可辨识组合（阿语 / detail 入口 / 提示音 / 减弱动态 / 高对比全开），写入带唯一隐私标记的上一位顾客资料、收藏（含与帮助页同名条目）、旧任务与回执，并真实播放旧任务本地提示音；
2. 打开帮助页建立真实 Cache API 缓存，核验表格、文字、站内链接与同名条目；
3. 站员点「换客清理」→ 二次确认（确认前断言未清除任何内容）；**清理期间用第二个标签页冷开新页面**，断言立即停在启用门、无法进入顾客流程；
4. 断言清理到可启用 **≤ 1.2s**、六步全部完成、旧语音第一步即静音；两个会话同时核验：五项设置原样保留、顾客三键/回执/登录态清除、sessionStorage 清空、Cache 清空、DOM 与全部存储值都找不到隐私标记；
5. 站员**启用下一位顾客**后，断言进入干净工作台、设置与 RTL/入口模式保持；再**刷新**新页面、**重开**旧页面复核；
6. 第二轮清理后做 **bfcache/前后台恢复**（含一次确定性的 `pageshow.persisted` 事件模拟）核验封存屏，并确认帮助页同名条目仍可打开、重建的仅为不含旧客标记的公共缓存；
7. 全程断言**无外部请求**（仅同源）、无 `pageerror`、无打印、无下载、未请求通知权限/未弹通知。

产物：`reports/cleansing-report.json` / `cleansing-report.md`，截图 `cleanse-gate-ready.png`、`cleanse-help-during.png`、`cleanse-help-final.png`、`cleanse-stale-bfcache.png`。

### 字体覆盖审计

```bash
/opt/python-3.12/bin/python3 -m pip install --target /tmp/pylibs fonttools brotli \
  -i https://pypi.tuna.tsinghua.edu.cn/simple
PYTHONPATH=/tmp/pylibs python3 scripts/font-audit.py
```

本次实测（`reports/font-coverage.json`）：

- 页面阿语字符共 **46** 个；备用字体 Noto Sans Arabic 覆盖 **46/46，缺失 0**（保证完整字形）；
- 细节字体 Noto Kufi Arabic 的 cmap 含 **1030** 个当前页未使用的阿拉伯区块字符（满足“细节字体含当前页不用字符”）。

### 本次交付实际执行的验证结果（最后一次 `npm run verify`，退出码 0，47 项断言全部 PASS）

| 场景（节流冷开） | 首次可办 `cta-interactive` | 正式说明可读 `formal-readable` | 确认入口字体前后最大位移 | 细节字体到达标记 |
| --- | --- | --- | --- | --- |
| 中文 `?lang=zh` | **516.8 ms**（限 1200） | **516.9 ms**（限 2500） | —（中文不加载阿语字体） | — |
| 阿语·备用即办 | **536.8 ms** | **536.9 ms** | **0 px**（限 6） | 3051 ms |
| 阿语·等待细节 | **523.4 ms** | **523.5 ms** | **0 px**（限 6） | 2320.6 ms（并观察到“等待细节字体”状态） |

- **中文会话网络请求中无任何 `.woff2` / 阿拉伯字体请求**（断言通过）；阿语会话请求备用字体 400/700 各 1 个且 `document.fonts` 就绪。
- **两种入口资源量**（ResourceTiming `transferSize` 实测，阿语会话）：
  - 入口一「备用字形先行」合计 **175019 B**，其中备用阿拉伯字体 **99668 B**（2 个 woff2），资源 5 条（文档/JS gzip/CSS gzip/2 字体）；
  - 入口二「等待细节字体」合计 **263431 B**，其中阿拉伯字体合计 **188080 B**（备用 2 + 细节 2），资源 7 条；细节字体两个文件实测各 44240 / 44172 B。
- **字体到达前后布局**：确认入口按钮矩形在到达前/后均为 `x16 y778 w358 h56`（CSS px），`Δ=(0,0,0,0)`，最大位移 **0 px ≤ 6 px**；回执 `receipt-audit` 表与 `verification-report.json` 保留了两种入口各自的前后矩形与位移。
- **金额核对**：VH-101 柜号 `L-07-12`、押金 `¥500.00`、使用费 `¥48.00`；VH-202 柜号 `L-12-08`、押金 `¥800.00`、使用费 `¥64.00`；合计押金 1300 / 使用费 112 / 应收 1412，与回执 JSON、PDF 一致；回执同时保留确认语言（`zh` / `ar`）与原始数值。
- **交错核对与打印**：8 个字段按 `VH-101→VH-202` 交替顺序点击，回执 `checks` 顺序模式 `ABABABAB`，每项带相对毫秒时间；打印按钮触发 `window.print` 计数 ≥1，并通过 Chromium 打印生成 A4 PDF（`receipt-zh.pdf` 2 页、阿语回执各 1 份）。
- **全链路状态**：中文与两个阿语场景的回执均依次完成 `confirmed → handed_over（站员登记钥匙/车况）→ released（调度员闸口 G-07）`，localStorage 状态断言通过；三场景均无 `pageerror`。
- **390 px 横向溢出**：对顾客回执、阿语站员、阿语调度页做了 `scrollWidth` 探针，`document.scrollWidth = 390`，无横向溢出（车况分段控件窄屏纵向堆叠、工作台表格在卡片内横向滚动、顶栏紧凑化）。

> 时序数值为该容器、该次运行在 CDP 节流条件下的实测，不同机器会有波动，但均有充足余量（首办约为阈值的 43%–50%）。

### 换客清理本次实测（最后一次 `npm run verify:cleansing`，退出码 0，59 项断言全部 PASS）

| 指标 | 实测 | 预算/要求 |
| --- | --- | --- |
| 清理开始 → 可启用（模块计时 `durationMs`） | **12.4 ms** | ≤ 1200 ms |
| 点击确认 → 新页面出现启用门（端到端挂钟） | 195 ms | 清理期间新页面必须被门拦截 |
| 点击确认 → 激活按钮可点（端到端挂钟） | 239 ms | ≤ 1200 ms（含浏览器事件开销仍远低于预算） |
| 六步清理 | 静音 → 会话存储 → 本地存储 → 内存回执 → Cache → 封存，全部完成 | 六步齐全 |
| 第二轮重复清理 `durationMs` | 11.2 ms | ≤ 1200 ms |

- **五项设置保留**：两会话（冷开新页面 + 发起清理的旧页面）清理前后 `station-base-settings-v1` 深比较完全一致（`lang=ar / entryMode=detail / soundCue / reduceMotion / highContrast`），启用并刷新后仍一致，RTL 方向与默认办理入口保持。
- **旧客内容不可取得**：顾客资料/收藏/旧任务三键、回执键 `car-station-state-v1`、登录态键全部删除；`sessionStorage.length=0`；`caches.keys()=[]`；对 localStorage 全量值与两个页面渲染正文做隐私标记扫描均为 0 命中；旧任务 WebAudio 提示音在第一步即停止（`isAudioActive=false`）。
- **同名条目与帮助可用**：顾客收藏的「还车验车快捷指引」「钥匙柜使用说明」（★ 同名）被删除，而 `/help.html` 帮助页在清理期间可冷开、同名条目与表格/站内链接均真实存在；帮助页重建的缓存只含公共页面（`help.html`、`./`），扫描缓存响应体无旧客标记。
- **缓存与恢复核验**：清理删除全部 Cache API 缓存；历史返回（本次实测 `navigation=back_forward`、未命中 bfcache 走整页重载）与确定性 `pageshow.persisted` 模拟两条路径都验证旧客标记不可得，后者命中封存屏 `cleanse-stale`，点重载后进入干净工作台。
- **无未经许可行为/无外部请求**：全程仅同源请求，外部请求 0；`pageerror` 0；打印 0 次、下载 0 个；`Notification.requestPermission` 调用 0 次、通知构造 0 次。

## 字体与性能设计（对照题目约束）

- **双字体策略 + 双入口**：阿语界面字体栈为 `'StationDetailArabic','StationFallbackArabic','Noto Sans Arabic','Geeza Pro','Tahoma','Segoe UI','WenQuanYi Zen Hei','Unifont',sans-serif`。备用字体通过带 `unicode-range` 的 `@font-face` 随阿语首屏立即加载，保证任何环境下阿拉伯字形完整；细节字体通过 `FontFace` API 在挂载后延迟 2200 ms 调度加载（模拟“晚到”），入口二点击时 `await` 其就绪（带 12 s 超时兜底）。
- **中文不取阿语字体**：中文会话不调用阿语字体加载器；阿语 `@font-face` 带阿拉伯 `unicode-range`，中文/拉丁字符不匹配，浏览器不会发起请求（E2E 网络断言零字体请求）。
- **位移 ≤ 6 px 的结构性保证**：确认入口位于 `position: fixed` 底栏，按钮固定高 56 px、单行 `nowrap`、底栏内边距锁定；字体切换只改变字形，不改变入口矩形。审计模块用 rAF + Resize 采样记录 CTA 历史矩形，并在细节字体 ready 后双帧采样前后布局，写入回执与报告。
- **1.2 s / 2.5 s 预算**：仅依赖 React 运行时，生产 JS gzip ≈ 68 KB、CSS gzip ≈ 5.4 KB，服务器对文本开启 gzip；关键标记 `cta-interactive` / `formal-readable` 在 React 首帧后立即打点，实测节流冷开约 0.52–0.68 s。
- **回执即审计凭证**：`ReceiptSheet` 订阅审计单例，细节字体晚到后回执中的资源量与“到达后布局”会实时补全；打印样式 `@media print` 仅输出 `#print-sheet`（隐藏顶栏、固定底栏与操作按钮），可直接打印为确认单/PDF。

## 换客清理设计（对照题目约束）

- **保留与清除的边界（白名单）**：清理只保留 `station-base-settings-v1`（五项设置）、`station-lang-v1`（与设置同步的语言首帧键）、清理状态/纪元/安装键；其余 localStorage 键（顾客资料 `station-guest-profile-v1`、收藏 `station-guest-favorites-v1`、旧任务 `station-guest-tasks-v1`、回执 `car-station-state-v1`、登录态 `station-session-v1` 等）一律先快照键名再删除。
- **不能边遍历实时 Storage 边按索引删除**：Chromium 的 `Storage` 是实时集合，反向索引 + `removeItem` 会因集合重排漏删（本工程调试时实测复现并修复）；实现改为先 `Array` 快照全部键名，再对快照逐项 `removeItem`，E2E 全量扫描保证零漏删。
- **1.2 秒预算**：同步存储清除在同一任务完成，Cache API 删除为本地 Promise（无网络），六步实测约 9–15 ms，远低于 1200 ms；预算与每步相对耗时显示在启用门。
- **两个会话同时安全**：清理状态在 React 挂载前即可从 localStorage 读出，冷开新页面首屏即启用门；同机标签页用 `storage` 事件、本页用 `station:cleansing` 自定义事件、bfcache 用 `pageshow.persisted`、前后台用 `visibilitychange` 四条通道复核顾客纪元 `station-guest-generation-v1`；旧文档恢复后只显示封存屏并要求重载，绝不渲染旧客内容。
- **真实页面内容而非仅查键**：E2E 同时断言存储层（localStorage/sessionStorage/Cache）与渲染层（`body.innerText`、组件 testid、帮助页同名条目、缓存响应体）都取不到旧客标记，避免“键删了但 DOM/缓存仍残留”。
- **零外部请求、零未经许可行为**：旧任务语音用 WebAudio 振荡器本地合成；清理不调用 `window.print`、不触发下载、不请求 `Notification` 权限；E2E 监听全部请求并断言仅同源。

## 说明

- 本工程为前端演示/交付工程：登录为前端校验，业务数据在浏览器本地；种子数据含 2 条回执（1 条待站员交接、1 条待调度放行），刷新不丢、可在浏览器中清除站点数据重置。
- 换客清理为纯前端本地模拟：所有数据都在同源 localStorage / sessionStorage / Cache API 内，无后端、无第三方请求；手动体验：打开顾客页，在「本机顾客内容」卡片点「载入上一位顾客演示数据」（或用 DevTools 写入 `station-guest-*` 键），调整五项设置后点顶栏「换客清理」走完整流程。
- 任务约束要求不调用任何 Skill、不做 Git 提交；工作区保持初始基线之上的工程文件与 `reports/` 验证证据。
