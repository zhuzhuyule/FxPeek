# 汇率快捷换算（Chrome 扩展）v1.6.0

支持全球 35 种主流及高频币种（美元、欧元、日元、人民币、英镑、港币、韩元、新台币、新加坡元、澳元、加元等）的 2+1 三连参照智能避重、常用价折叠微条、源/目标接缝一键互换、480×596 舒展 Popup 与零权限独立小窗模式、最近转化 Pin 固定与原生 SVG 汇率走势监控、跟随系统深/浅色双皮肤及高精度网页价格自动识别。

## v1.6.0 核心升级（2+1 三连参照、常用价折叠收纳、接缝互换与独立小窗）

- **2+1 三连参照模式与智能避重（`.fx-result-card` / `#thirdRefRow`）**：
  - 统一结果卡片下联实时展示第三参考币种（默认偏好 `USD`，持久化 `fx-third-ref-enabled` / `fx-third-ref-currency`），当源或目标币种与偏好碰撞时按 `USD → EUR → CNY → GBP` 队列自动派生避重并展示「自动避重」徽标，绝不篡改已存偏好；离开碰撞后自动恢复原偏好。
  - 复用 5 列对齐选币器（`mode="third"`），对当前源/目标币种标注只读状态角标并拦截撞车选择；支持一键复制、折叠隐藏与主目标次行零纵向开销「`+ 参考币`」恢复入口。
- **常用价默认折叠微条与展开完整管理闭环（`fx-amounts-expanded`）**：
  - 默认以单行微胶囊条呈现（宽屏 `≥420px` 展前 5 颗、紧凑 `≤419px` 展前 4 颗，空数组展示「`+ 添加常用价`」），净省 42px 纵向高度留给最近转化列表；展开态完整保留 5 列网格、点击填数、`×` 删除、`+` 行内新增（升序去重闪烁）与恢复默认闭环。
- **源/目标接缝悬浮高清原生 SVG 互换按钮（`#swapBridgeBtn`）**：
  - 卡片接缝居中悬浮 `30×30px` 原生双箭 SVG 按钮（Hover 顺滑旋转 `180°`，遵循 `prefers-reduced-motion`），全档位（`R=1~6` 及窄/矮视口）恒保上下安全净空实现 0 像素遮挡；点击支持弹层静默清理、原子互换双落盘、同币种自愈及有效金额防抖记历史（不改动自定义排序）。
- **Popup 默认升级 `480×596`（v2 无损迁移）与零新增权限独立小窗（`?mode=window`）**：
  - Popup 默认尺寸升级为 `480×596px`（合法上限 `596px`），`resolveMigratedPopupSize` 将旧默认 `468×560` 无损升级为 `480×596`，完整保留旧版手调自定义尺寸。
  - 顶栏最右端新增「`↗` 独立小窗」按钮（`#popoutWindowBtn`），经 `BroadcastChannel` 单例唤醒已有小窗或零权限调用 `chrome.windows.create` 打开 `520×760` 无高度上限独立窗口；小窗与 Popup 经 `chrome.storage.onChanged` 实时单向只读同步（焦点安全防覆盖输入），且独立小窗绝不覆写 `fx-popup-size`。
- **严格隔离与安全红线**：
  - **0 新增权限**（维持 `storage`、`alarms` 与既有双汇率域名）、**0 外部依赖**、**0 `innerHTML` / `eval`**、**0 内联脚本**；`content.js`、`content.css`、`shared/parser.js`、`background.js` 保持零字节改动；E6 配额回收永久保护新增配置键。

## v1.5.1 核心升级（舒展默认尺寸、全高弹性布局与无抖动拖拽缩放）

- **舒展默认尺寸与全高纵向 Flex 真弹性布局**：
  - 默认弹窗尺寸由 `388px` 升级为 **`468×560px`**（合法钳位区间 `388~760px × 440~592px`，稳居 Chrome MV3 Popup `800×600px` 硬上限内）；`html/body` 采用显式 CSS 变量尺寸与全高纵向 Flex 布局，额外空间 100% 分配给「最近转化」列表（彻底移除旧 `93px / 61px` 高度死限）、「汇率一览」列表（移除 `382px` 固定高度）、6 列快捷网格与三大自适应浮层（`#fxCurrencyPicker`、`#fxSortSheet`、`#fxTrendPopover`），无底部死白，全尺寸（含极限 `388×440` + `R=6` 行）零裁切、零横向溢出。
- **Chrome 右上角锚定弹窗专用无抖动拖拽缩放**：
  - 基于 `Pointer Events`（`setPointerCapture`）+ 屏幕物理坐标 **`e.screenX / e.screenY`**（杜绝 `clientX/clientY` 引发的左扩震荡）提供左下角主视觉握柄、左边、底边、右下角与右边五路拖拽热区；拖拽期间实时浮现明暗双皮适配的等宽尺寸轻提示胶囊，双击左下/右下角握柄平滑复位默认 `468 × 560`（同时支持左下角握柄键盘焦点无障碍调节与复位）。
- **MV3 CSP 合规首帧零闪烁持久化与严格隔离**：
  - 零内联 `<script>`，在 `popup.js` 顶层同步执行块读取 `localStorage['fx-popup-size']` 首帧直注尺寸变量并与 `chrome.storage.local['fx-popup-size']` 双向同步（E6 配额回收绝不误删）；**0 新增权限**、**0 外部依赖**、**0 `innerHTML` / `eval`**，`content.js`、`content.css`、`shared/parser.js` 保持零字节改动。

## v1.5.0 核心升级（Popup 全面重构与汇率趋势监控）

- **精简单行顶栏（26px）与双 Tab 目标同步**：
  - 将原双行顶栏收拢为单行 `26px`（品牌 + `v1.5` 标签、快捷换算/汇率一览分段 Tab、网页自动开关与强制刷新按钮），立省 `35px` 纵向高度；「汇率一览」Tab 顶栏升级为搜索框 + `#ratesTargetBtn` 目标基准切换工具栏，与主换算区实时同步。
- **融合源区主卡（`.fx-source-hub`）与 1~6 行动态网格**：
  - 上部集成 `1~6` 行步进调节器（`[− | N行 ▾ | +]` + 速选气泡）与 `[≡ 排序]` 入口，6 列上下双层紧凑瓦片（支持 `CLP$` 4 字符符号零裁切、选中态零抖动）；默认 2 行（首行 `USD / EUR / JPY / CNY / GBP`，前 11 项全覆盖高频货币）；`1~5` 行尾格为 `🌐 +N / 更多`（带非网格币种扩展选中态），`6` 行满载 35 币种时尾格语义自动切为 `🌐 35 / 搜索` 并直聚搜索框。
  - 中部放大源币种信息与 `26px` 等宽右对齐金额输入框（4 档缩字防溢出，完整保留 E4/E5 净化与智能粘贴）；底部无缝停靠浅底「常用价」区（保留自定义增删改、`[]` 空态与恢复默认，6 行紧凑态同步保留恢复默认入口）。
  - 通过 `body[data-quick-rows="1..6"]` 自适应密度阶梯，全档位在 `388px` 与极限 `360px` 视口下单屏高度均 `≤ 580px` 且零横向溢出。
- **目标单行大区间（`.fx-target-bar`）与智能翻转 Autosuggestion 选币器**：
  - 目标币种触发胶囊 `#targetCurBtn`、24px 实时折算价（4 档缩字防 17 位亿级 VND/KRW 溢出）、复制按钮与底部换算比收拢至单行大区间。
  - `#fxCurrencyPicker` 升级为 `40px` 紧凑搜索栏 + 5 列像素对齐 + 零 `innerHTML` `<mark>` 关键词高亮 + 向下/向上自动翻转（`data-placement="bottom"|"top"`）防裁切 + IME 组合态 50ms Enter 防误触，完整守卫 E1 撞车自动互换与 E2 1:1 不改全局目标。
- **最近转化 Pin 升级与 Hover 纯 SVG 走势曲线监控**：
  - 原地向后兼容升级 `fx-recent-history`（独立配额 **6 Pin + 6 普通 LRU**），汇率更新后全列表实时重算并 300ms 微闪；重复换算已 Pin 同项不增行不覆写原基准（E9）；清空仅删未固定项并支持 4 秒撤销（E10），单删已 Pin 项同样支持 4 秒完整还原。
  - 相对 Pin 涨跌采用方向 SVG（`↗ / ↘ / —`）+ 暖铜橙 / 海洋蓝 / 岩灰去歧义语义色（`|Δ%| < 0.01%` 持平死区，行内 56px 紧凑格式 + Popover 2 位精确小数）。
  - Hover 满 `150ms`（离开 `180ms` 宽限、竞态丢旧包、边缘自动夹紧）弹出 `264px` 原生 7 层 SVG 折线图 Popover；Service Worker 新增 `FX_GET_HISTORY`（28 种 ECB 币种走 `api.frankfurter.dev/v1/` 30 天单飞缓存与 ≤14 天离线回退，7 种非 ECB 币种 `TWD/VND/EGP/CLP/RUB/AED/SAR` **0 次外网请求**直走 `fx-pin-snapshots` 每日本地快照）。
- **单一有序列表 `fx-popular-order` 与零依赖排序浮层（`.fx-sort-sheet`）**：
  - 35 币种全排列统一驱动 `1~6` 行头部截取 `min(35, 6R-1)`；内置原生拖拽 + `Alt+↑/↓` 键盘排序 + `⤒ / ↑ / ↓` 三键组 + 动态可见分界线 + 搜索态防错守卫（隐藏分界线并仅留一键置顶）+ 一键恢复默认与脏数据自动自愈。
- **严格隔离与安全红线**：
  - **0 新增权限**（沿用 `storage`、`alarms` 与既有双汇率域名）、**0 外部依赖**、**0 `innerHTML` / `eval`**；`content.js`、`content.css`、`shared/parser.js` 零字节改动。

## v1.4.2 核心升级

- **受控管理 `selectionTimer` 与插件 UI 事件跳过**：模块级管理划词防抖定时器并在 `hideSelUI()` / `showDirectCard()` 入口统一清理，全局 `mouseup` 监听跳过 `.fx-badge` / `.fx-card` / `[data-fx-ui="1"]` 内部事件，彻底根治点击内联微标后 50ms 浮卡闪现消失与卡片内点击自毁问题；外部点击收起升级为捕获阶段（`{ capture: true }`）的 `pointerdown` / `mousedown` 双守卫。
- **浮卡来源隔离（`dataset.fxSource = 'badge' | 'selection'`）**：显式区分微标点击与划词唤起两类浮卡来源，微标浮卡展开且无新有效划词选区时 `handleSelection()` 直接保护不误关，同时支持新划选有效价格时平滑切换为划词浮卡。
- **零穿透事件冒泡隔离**：为 `.fx-badge` 补齐 `pointerdown`/`mousedown`/`pointerup`/`mouseup` 冒泡阻断并保留 `click` 默认跳转防护；为 `.fx-card` 根节点补齐 `pointerdown`/`mousedown`/`pointerup`/`mouseup`/`click` 冒泡隔离（严禁调用 `preventDefault()`），确保原生 `<select>` 下拉框及内部按钮稳定交互且零事件穿透至 Google One `jsaction` 等宿主容器。

## v1.4.1 核心升级（网页价格识别 SPA 兼容性加固）

- **裸 `¥` 页面语言画像与同页一致性推断**：新增 `samplePageYenProfile`，剔除扩展 UI 后统计页面语言特征与裸 `¥` 分布；英文/非中文日本区定价页（如 Google One）下 `< 1000` 的整数裸 `¥`（如 `¥720`、`¥725`）与同页 `¥1,280`/`¥2,900` 统一稳定识别为 `JPY`；纯中文站点（含无 `lang` 属性页）严守防误报红线，`¥720`/`¥1,280`/`¥2,999` 一律判为 `CNY`。
- **无障碍 `sr-only` + `aria-hidden="true"` 双轨结构全面兼容**：扩展视觉隐藏检测覆盖混淆类名的 `clip-path: inset(50%+)`、`clip: rect(0,0,0,0)`、`overflow: clip`、屏外定位与主流框架隐藏类，并新增 `isA11yScreenReaderTwin` 同父双轨兄弟节点判定（无外部样式下亦可精准跳过屏幕阅读器专轨、保留可见 `aria-hidden="true"` 价格并零重复插标）。
- **Incremental DOM / VDOM 外部擦除自愈与显隐属性监听**：区分扩展主动移除（`data-fx-self-removed="1"`）与宿主框架（`idom` / React / Vue）水合擦除，外部移除 `.fx-badge` 后自动触发防抖重扫自愈（内置 4 秒 4 次 `WeakMap` 限流防死循环）；同步监听 `class` / `style` / `hidden` / `aria-hidden` 显隐切换补扫。
- **大字号主价与划线价样式强隔离**：内联微标字号收口为 `clamp(11px, 0.78em, 13.5px)` 并补充 `flex-shrink: 0`、`vertical-align: middle` 与 `text-decoration: none` / `font-style: normal`，防止撑爆大字卡片或继承划线原价删除线。

## v1.4.0 核心升级

- **跟随系统深/浅色双皮肤（零开关、实时生效）**：
  - Popup 与网页划选浮层/内联微标均自动跟随系统外观（`color-scheme: light dark` + `@media (prefers-color-scheme: dark)`），浅色保留高质感明皮默认，深色全量覆写高对比语义 Token（WCAG 2.1 AA 合规）与 `!important` 宿主隔离。
- **自定义 5 列严格对齐货币选择弹层（`#fxCurrencyPicker`）**：
  - 内置互斥分组、6 档相关性实时搜索、跨组循环键盘导航、IME 输入法双重防护与弹层焦点陷阱；网页端原生下拉框同步采用双分组排序。

## v1.3.0 基础能力（完整保留）

- **MV3 Service Worker 每日自然日缓存 + 双源主备容错**：主源 `open.er-api.com`（35/35 全量覆盖）失败自动降级备源 `api.frankfurter.dev`（合并保护非 ECB 币种并记录 `staleCodes`）；同自然日重复打开 Popover **0 网络请求**。
- **网页自动识别精度与性能重构（DIAG-01 ~ DIAG-12）**：存活徽章动态配额、视口优先挂载、`data-fx-raw` 动态 SKU 原地更新与多语种高精度价格解析。

## 安装步骤（加载未打包扩展）

1. 打开 Chrome，访问 `chrome://extensions`；
2. 开启右上角「开发者模式」；
3. 点击「加载已解压的扩展程序」，选择本文件夹目录 `fx-converter-extension`；
4. 点击 Chrome 工具栏图钉将插件固定即可使用。若此前已加载，点击卡片上的 **↻ 重新加载** 即可。
