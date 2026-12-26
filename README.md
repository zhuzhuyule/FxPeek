<div align="center">

# FxPeek

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/E1V62BT4K7)

**轻量、零依赖、即看即算的 Chrome 多币种汇率换算扩展（Manifest V3）**

<p>
  <img src="docs/assets/flag-cn.svg" alt="简体中文" width="18" height="12" />&nbsp;<strong>简体中文</strong>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="./README.en.md"><img src="docs/assets/flag-us.svg" alt="English" width="18" height="12" />&nbsp;English</a>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-0d9488.svg)](./LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2563eb.svg)](./manifest.json)
[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-0f766e.svg)](https://chromewebstore.google.com/detail/fxpeek-%E6%B1%87%E7%8E%87%E5%BF%AB%E6%8D%B7%E6%8D%A2%E7%AE%97/aafailikghbkfjkhcjpkajmdbkjbedei)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-059669.svg)](#隐私与权限透明说明)
[![35 Currencies](https://img.shields.io/badge/Currencies-35-475569.svg)](#核心特性)

<p>
  <a href="https://chromewebstore.google.com/detail/fxpeek-%E6%B1%87%E7%8E%87%E5%BF%AB%E6%8D%B7%E6%8D%A2%E7%AE%97/aafailikghbkfjkhcjpkajmdbkjbedei"><strong>Chrome 商店一键安装</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://fxpeek.ause.cc"><strong>产品官网 &amp; 在线试算</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://github.com/zhuzhuyule/FxPeek/releases/latest">下载最新版 (.zip)</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://blog.ause.cc/posts/fxpeek-chrome-extension/">工程实战复盘</a>
</p>

浏览海外 VPS、SaaS 订阅、海淘定价页时自动折算价格微标；打开弹窗即享 2+1 三连参照、汇率一览、Pin 涨跌监控与独立小窗。

</div>

---

## 核心特性

- **网页外币无感标牌与划词浮卡**：自动识别美元、欧元、日元、英镑、港币、韩元等 35 种全球主流货币价格并在旁挂载轻量折算微标；兼容复合 `ISO+符号`（如 `HKD$120` / `$120 CAD`）、欧式整元横线（`€ 19,-` / `CHF 49.-`）、量级后缀（`$120K` / `1,280万円`）、微单价（`$0.00025`）、拆分 DOM 价格节点、裸 `¥` 页面语境区分、无障碍 `sr-only` 双轨去重及 React / Vue / Incremental DOM 水合自愈；支持按站点一键停用与窄容器防撑破保护。
- **2+1 三连参照与智能避重**：主换算结果卡下联实时展示第三参考币种（默认 `USD`）；当源币种或目标币种与参考偏好碰撞时，按 `USD → EUR → CNY → GBP` 队列自动派生避重并标注「自动避重」，绝不篡改已存偏好。
- **常用价默认折叠微条 & 安全四则运算**：主金额框内置零 `eval` 四则运算（如 `4.99 * 12`、`29.9 + 6.5`）；常用价默认以单行微胶囊呈现高频金额，展开后支持 5 列网格管理、本地化格式新增与一键恢复默认。
- **源/目标接缝一键互换**：卡片接缝居中悬浮原生 SVG 双箭互换按钮，全行数档位零遮挡，一键原子互换源/目标币种并同步落盘。
- **`480×596` 拖拽缩放 + 零权限独立小窗**：支持左下/右下角与边缘无抖动拖拽调节弹窗尺寸并自动持久化；顶栏一键弹出独立小窗（`BroadcastChannel` 单例唤醒、解除 Chrome Popup 高度限制），与主弹窗实时同步且不新增任何权限。
- **最近转化 Pin 监控与交互式 SVG 走势**：独立配额 `6 Pin + 6 普通 LRU`，汇率刷新后全列表实时重算并展示相对 Pin 基准涨跌幅（方向 SVG + 去歧义语义色）；Hover 已固定记录即弹出原生纯 SVG 折线走势图，支持悬停十字准星查看逐日汇率与折算金额。
- **全键盘 5 列选币器与 1~6 行快捷源区**：35 币种统一排序、6 列快捷瓦片（1~6 行可调）与 6 档相关性实时搜索选币器，支持 IME 防误触与跨组循环键盘导航。
- **浅/深双皮自动跟随系统**：无多余开关，默认干净浅色明皮，同时通过 `prefers-color-scheme` 实时适配深色模式与宿主页面样式强隔离；自动探测平台旗帜 Emoji 字形缺失并平滑回退双字母徽标。

---

## 界面预览

### 弹窗主界面 & 35 币种汇率一览

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/popup-main.png" alt="FxPeek 主界面：2+1 三连参照、接缝互换与 Pin 涨跌监控" width="420" />
      <br />
      <sub><strong>快捷换算</strong> · 2+1 三连智能避重 / 常用价折叠 / Pin 涨跌监控</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/popup-rates.png" alt="FxPeek 汇率一览：35 币种 6 列对齐对照与目标基准切换" width="420" />
      <br />
      <sub><strong>汇率一览</strong> · 35 币种 6 列对齐对照 / 实时目标基准切换</sub>
    </td>
  </tr>
</table>

### 网页外币自动折算微标 & 点击即时浮卡

<p align="center">
  <img src="docs/screenshots/webpage-badges.png" alt="FxPeek 网页外币自动折算微标与即时折算浮卡" width="880" />
</p>

---

## 30 秒快速安装

### 方式一：Chrome 应用商店一键安装（推荐）

前往 [Chrome Web Store - FxPeek](https://chromewebstore.google.com/detail/fxpeek-%E6%B1%87%E7%8E%87%E5%BF%AB%E6%8D%B7%E6%8D%A2%E7%AE%97/aafailikghbkfjkhcjpkajmdbkjbedei) 点击「添加至 Chrome」，后续自动静默更新。

### 方式二：下载 Release 压缩包

1. 前往 [GitHub Releases](https://github.com/zhuzhuyule/FxPeek/releases/latest) 下载最新版 **`FxPeek-v1.8.0.zip`** 并解压到本地目录；
2. 在 Chrome / Edge / Brave 地址栏打开 `chrome://extensions/`；
3. 开启右上角 **「开发者模式」**；
4. 点击 **「加载已解压的扩展程序」**，选择刚刚解压出的目录；
5. 点击浏览器右上角扩展拼图图标，将 **FxPeek** 固定到工具栏即可使用。

### 方式三：通过 Git 源码加载

```bash
git clone https://github.com/zhuzhuyule/FxPeek.git
```

打开 `chrome://extensions/` 开启「开发者模式」→ 点击「加载已解压的扩展程序」→ 选择克隆后的 `FxPeek` 根目录即可。后续更新执行 `git pull` 并在扩展管理页点击 **↻ 重新加载**。

---

## 隐私与权限透明说明

FxPeek 坚持最小权限原则：**零埋点、零追踪、零外部 CDN / 第三方依赖、零 `innerHTML` / `eval` / 内联脚本**。所有偏好设置、自定义常用价与最近转化记录均仅保存在你的本地浏览器中，不向任何私人服务器上传数据。

| 权限 / 域名 | 用途说明 | 是否上传个人数据 |
| --- | --- | --- |
| `storage` | 本地持久化汇率缓存、币种偏好、窗口尺寸、Pin 记录与常用价 | 否（仅本地存储） |
| `alarms` | 每日定时后台静默刷新一次汇率（同自然日重复打开 0 网络请求） | 否 |
| `https://open.er-api.com/*` | 主汇率数据源（35 种主流货币全量覆盖） | 否（仅公开 GET 汇率） |
| `https://api.frankfurter.dev/*` | 备用容错数据源与 28 种 ECB 币种 30 天历史走势查询 | 否（仅公开 GET 汇率） |
| `content_scripts (<all_urls>)` | Chrome 加载时会提示“读取和更改您在访问的网站上的所有数据”；该声明仅用于纯本地 DOM 识别网页外币价格并挂载折算微标/划词浮卡，可通过弹窗顶栏「自动」开关随时一键关闭 | 否（绝不上传任何网页内容或浏览记录） |

> 7 种非 ECB 币种（`TWD` / `VND` / `EGP` / `CLP` / `RUB` / `AED` / `SAR`）的历史走势直接由本地每日快照驱动，**0 次外网请求**。

---

## 版本演进历史

<details>
<summary>展开查看 v1.8.0 ~ v1.3.0 更新记录</summary>

### v1.8.0
- **网页识别全面升级**：新增优先级 6 复合 `ISO + 符号` / `符号 + 数字 + ISO` 识别（修复 `HKD$120` 漏识及 `HKD $120` / `$120 CAD` / `$9.990 CLP` 误判美元）；补全韩文 `원`、欧洲/瑞士/北欧整元横线（`€ 19,-` / `CHF 49.-` / `SEK 199:-`）、微单价 6 位小数（`$0.00025/1K tokens`）及量级后缀（`$120K` / `$1.5M` / `1,280万円` / `¥5亿`）；新增拆分 DOM 价格序列识别与 SaaS/VPS 计费短语过滤，支持穿透 open ShadowRoot。
- **P0 修复与性能重构**：修复瑞郎撇号逗号小数（`1'299,50`）、新增常用价漏传 `currencyHint`、MV3 Service Worker 快照未 `await` 与多价格自由文本锚点失配；自动标牌关闭/停用时实现零 DOM 扫描，新增 `styleCache` 计算样式缓存与 `extractStructuredPriceText` 早停短路；修复窄容器微标撑爆布局及 `TWD` 等缺失旗帜字形的豆腐块回退。
- **交互进阶（零新增权限）**：主金额框内置零 `eval` 安全四则运算（支持 `+ - * / ( )` 与 `=` 快捷求值）；支持按站点域名一键停用/恢复自动微标（浮卡与弹窗底栏双入口）；新增首次安装自动折算引导条；原生 SVG 走势图新增悬停十字准星与逐日汇率读数；优化 `388px` 窄窗副栏挤压，并补齐基于 Node 内置 `node:test` 的零依赖自动化回归测试。

### v1.7.1
- 新增底栏赞助、GitHub Issue 与邮箱反馈入口，精简商店扩展摘要。

### v1.7.0
- 全球 35 种货币完整本地化数字格式（5 大分组/小数体系：英美逗号点、欧式/土耳其点逗号、空格逗号、瑞士撇号与印度 `2-2-3`），全面统一展示、输入、粘贴与复制语义。

### v1.6.1
- 优化顶栏布局间距：将品牌标题区（`FxPeek v1.6.1`）与功能切换区（`快捷换算` / `汇率一览`）调整为靠左紧凑编组，右侧操作区稳固贴右，在 `388px` 紧凑宽、默认 `480×596` 及独立小窗宽屏下均保持均衡视觉层次与零横向溢出。
- 新增中英双语文档（`README.md` / `README.en.md`）与纯矢量国旗 SVG 图标切换入口，优化开源项目主页阅读体验。

### v1.6.0
- 新增 **2+1 三连参照与智能避重**（默认 `USD`，碰撞时按 `USD → EUR → CNY → GBP` 自动派生并保留原偏好）。
- 新增 **常用价默认折叠微条**（单行微胶囊省出 42px 纵向空间，展开后保留完整增删与恢复默认闭环）。
- 新增 **源/目标接缝悬浮原生 SVG 互换按钮**（全档位零遮挡、原子互换落盘）。
- Popup 默认尺寸无损升级为 **`480×596`**，顶栏新增零权限 **独立小窗**（`BroadcastChannel` 单例唤醒 + 实时同步）。
- 正式更名为 **FxPeek** 并以 MIT 协议开源发布。

### v1.5.1
- 升级默认弹窗尺寸为 `468×560` 并重构为全高纵向 Flex 布局，将额外空间完整分配给最近转化与汇率一览列表。
- 基于 `Pointer Events` + 屏幕物理坐标实现无抖动多向拖拽缩放与尺寸胶囊提示，双击握柄平滑复位默认尺寸。

### v1.5.0
- 顶栏收拢为 `26px` 单行设计，新增融合源区主卡（1~6 行可调 6 列快捷网格 + 原生拖拽/键盘排序浮层）。
- 升级最近转化记录为 **6 Pin + 6 普通 LRU** 独立配额，新增相对 Pin 涨跌幅语义标签与 Hover 原生 SVG 走势曲线监控。
- 目标区与选币器升级为 5 列对齐 + 关键词高亮 + 自动上下翻转防裁切。

### v1.4.2
- 受控管理 `selectionTimer` 并隔离插件 UI 事件冒泡，修复点击内联微标后浮卡闪退及宿主事件穿透问题。
- 显式区分 `badge` / `selection` 两类浮卡来源，优化交互稳定性。

### v1.4.1
- 新增裸 `¥` 页面语境画像（日本区外文定价页识别 `JPY`，中文站严守 `CNY` 防误报红线）。
- 兼容无障碍 `sr-only` + `aria-hidden="true"` 双轨价格结构，新增 Incremental DOM / React / Vue 擦除自愈与大字/划线价样式隔离。

### v1.4.0
- 新增跟随系统深/浅色双皮肤（`prefers-color-scheme`）与自定义 5 列对齐货币选择弹层。

### v1.3.0
- 建立 MV3 Service Worker 每日自然日缓存与 `open.er-api` + `frankfurter` 双源主备容错机制，重构网页高精度价格解析与视口优先挂载引擎。

</details>

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源，欢迎提交 Issue 与 Pull Request。
