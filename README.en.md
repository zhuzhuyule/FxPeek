<div align="center">

# FxPeek

**Lightweight, Zero-Dependency Chrome Currency Converter Extension (Manifest V3)**

<p>
  <a href="./README.md"><img src="docs/assets/flag-cn.svg" alt="简体中文" width="18" height="12" />&nbsp;简体中文</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <img src="docs/assets/flag-us.svg" alt="English" width="18" height="12" />&nbsp;<strong>English</strong>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-0d9488.svg)](./LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2563eb.svg)](./manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-059669.svg)](#privacy-and-permissions)
[![35 Currencies](https://img.shields.io/badge/Currencies-35-475569.svg)](#key-features)

<p>
  <a href="https://fxpeek.ause.cc"><strong>Official Website &amp; Live Demo</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://github.com/zhuzhuyule/FxPeek/releases/latest">Download Latest (.zip)</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://blog.ause.cc/posts/fxpeek-chrome-extension/">Engineering Notes</a>
</p>

Automatically converts foreign prices inline while browsing global VPS, SaaS pricing, and cross-border shopping pages; open the popup for a 2+1 three-way reference, 35-currency rate overview, pinned rate-change tracking, and a standalone window.

</div>

---

## Key Features

- **Inline Webpage Price Badges & Selection Popover**: Automatically detects prices across 35 major global currencies (USD, EUR, JPY, GBP, HKD, and more) and attaches lightweight converted badges inline; disambiguates bare `¥` by page context (`JPY` on Japan-locale pricing pages while strictly preventing false positives on Chinese sites), handles accessible `sr-only` dual-track deduplication, and self-heals across React / Vue / Incremental DOM re-renders. Click any badge or select price text to open an interactive instant-conversion card.
- **2+1 Three-Way Reference with Smart Collision Avoidance**: Displays a live third reference currency (default `USD`) directly beneath the primary conversion result. When the source or target currency collides with your saved reference preference, it automatically falls back along the `USD → EUR → CNY → GBP` queue with an auto-avoid label without overwriting your stored preference.
- **Collapsible Quick-Amount Strip**: Collapses frequent amounts into a single-row micro-pill bar by default to give recent conversions more vertical breathing room; expand anytime for a 5-column grid with custom add/delete and one-click reset to defaults.
- **One-Click Seam Swap Button**: A native SVG dual-arrow swap button floats cleanly on the seam between the source and target cards with zero occlusion across all quick-row heights, swapping source and target currencies atomically and persisting immediately.
- **`480×596` Drag-to-Resize + Zero-Permission Standalone Window**: Smoothly resize the popup from bottom corners or edges with automatic size persistence; launch a standalone window from the top bar (`BroadcastChannel` singleton focus, lifting Chrome Popup height limits) with real-time bidirectional sync and zero extra permissions.
- **Pinned Rate-Change Monitoring & 14-Day / Since-Pin / 30-Day SVG Trends**: Dedicated `6 Pin + 6 LRU` history slots that recalculate live on rate refresh and display directional delta pills (SVG arrows + unambiguous semantic colors) relative to the pinned baseline. Hover any pinned entry to inspect its native pure-SVG trend chart.
- **Full-Keyboard 5-Column Currency Picker & 1–6 Row Quick Source Grid**: Unified 35-currency ordering, customizable 6-column quick tiles (1–6 rows), and a 6-tier relevance live-search picker with IME composition protection and cyclic keyboard navigation.
- **Automatic Light & Dark Themes**: No extra toggles required—clean light theme by default, seamlessly adapting to system dark mode via `prefers-color-scheme` with strict style isolation from host webpages.

---

## Interface Preview

### Popup Main View & 35-Currency Rate Overview

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/popup-main.png" alt="FxPeek Main View: 2+1 three-way reference, seam swap, and pinned rate-change tracking" width="420" />
      <br />
      <sub><strong>Quick Convert</strong> · 2+1 smart collision avoidance / collapsible quick amounts / pinned rate tracking</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/popup-rates.png" alt="FxPeek Rate Overview: 35 currencies in a 6-column aligned matrix with live target switching" width="420" />
      <br />
      <sub><strong>Rate Overview</strong> · 35-currency 6-column matrix / instant target base switching</sub>
    </td>
  </tr>
</table>

### Inline Webpage Price Badges & Instant Popover Card

<p align="center">
  <img src="docs/screenshots/webpage-badges.png" alt="FxPeek inline webpage currency conversion badges and instant popover card" width="880" />
</p>

---

## 30-Second Quick Install

### Option 1: Download the Release ZIP (Recommended)

1. Go to [GitHub Releases](https://github.com/zhuzhuyule/FxPeek/releases/latest), download the latest **`FxPeek-v1.6.1.zip`**, and unzip it to a local folder;
2. Open `chrome://extensions/` in Chrome, Edge, or Brave;
3. Turn on **Developer mode** in the top-right corner;
4. Click **Load unpacked** and select the extracted folder;
5. Click the browser toolbar's Extensions puzzle icon and pin **FxPeek** for one-click access.

### Option 2: Load from Git Source

```bash
git clone https://github.com/zhuzhuyule/FxPeek.git
```

Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, and select the cloned `FxPeek` root directory. To update later, run `git pull` and click **↻ Reload** on the extensions page.

---

## Privacy and Permissions

FxPeek follows strict least-privilege design: **zero analytics, zero tracking, zero external CDNs or third-party dependencies, and zero `innerHTML` / `eval` / inline scripts**. All preferences, custom quick amounts, and conversion history stay strictly inside your local browser and are never uploaded to any private server.

| Permission / Host | Purpose | Uploads Personal Data? |
| --- | --- | --- |
| `storage` | Persists local exchange-rate cache, currency preferences, window dimensions, pinned items, and quick amounts | No (local storage only) |
| `alarms` | Triggers a quiet daily background rate refresh (0 network requests on repeated opens within the same calendar day) | No |
| `https://open.er-api.com/*` | Primary exchange-rate feed covering all 35 supported currencies | No (public GET rates only) |
| `https://api.frankfurter.dev/*` | Fallback feed and 30-day historical trend series for 28 ECB currencies | No (public GET rates only) |
| `content_scripts (<all_urls>)` | Chrome displays "Read and change all your data on all websites" on load; used strictly for local DOM price detection to render inline badges and selection popovers, and can be toggled off anytime via the top-bar "Auto" switch | No (never uploads page content or browsing history) |

> Historical trends for the 7 non-ECB currencies (`TWD` / `VND` / `EGP` / `CLP` / `RUB` / `AED` / `SAR`) are powered directly by local daily snapshots with **0 external requests**.

---

## Release History

<details>
<summary>Expand to view v1.6.1 ~ v1.3.0 changelog</summary>

### v1.6.1
- Refined top-bar spacing: grouped the brand title (`FxPeek v1.6.1`) and mode tabs (`Quick Convert` / `Rate Overview`) cleanly on the left while anchoring action controls on the right, preserving balanced spacing and zero horizontal overflow across compact (`388px`), default (`480×596`), and wide standalone window layouts.
- Added bilingual documentation (`README.md` / `README.en.md`) with crisp pure-vector SVG flag icons for quick language switching.

### v1.6.0
- Added **2+1 Three-Way Reference with Smart Collision Avoidance** (defaults to `USD`; auto-derives along `USD → EUR → CNY → GBP` on collision while preserving saved preferences).
- Added **Collapsible Quick-Amount Strip** (single-row micro-pills save 42px of vertical height while keeping full add/delete/reset controls when expanded).
- Added **Floating Native SVG Seam Swap Button** between source and target cards with atomic swap & persistence.
- Upgraded default popup dimensions to **`480×596`** and introduced a zero-permission **Standalone Window** (`BroadcastChannel` singleton focus + real-time sync).
- Officially rebranded to **FxPeek** and released as open source under the MIT License.

### v1.5.1
- Upgraded default popup size to `468×560` with full-height vertical Flex layout, giving extra space to recent conversions and the rate matrix.
- Implemented jitter-free multi-edge drag-to-resize using `Pointer Events` + physical screen coordinates with a live dimension HUD and double-click grip reset.

### v1.5.0
- Streamlined the top bar into a `26px` single-row header and unified the source hub card (adjustable 1–6 row × 6-column quick grid + native drag/keyboard reorder sheet).
- Upgraded recent conversions to dedicated **6 Pin + 6 LRU** quotas with relative pinned-rate delta tags and hover pure-SVG trend charts.
- Upgraded the target picker to a 5-column aligned grid with keyword highlighting and automatic flip positioning.

### v1.4.2
- Managed `selectionTimer` deterministically and isolated extension UI event bubbling, fixing popover flicker when clicking inline badges and host-page event bleed-through.
- Explicitly separated `badge` and `selection` popover origins for steadier interactions.

### v1.4.1
- Added page-context profiling for bare `¥` (detects `JPY` on Japan-locale foreign pricing pages while protecting Chinese sites from false positives).
- Added dual-track accessible `sr-only` + `aria-hidden="true"` price support, Incremental DOM / React / Vue re-render self-healing, and display/strikethrough price style isolation.

### v1.4.0
- Added automatic light/dark themes following `prefers-color-scheme` and a custom 5-column currency picker popover.

### v1.3.0
- Built the MV3 Service Worker calendar-day cache with `open.er-api` + `frankfurter` dual-source failover and overhauled the high-precision webpage price parser and viewport-first mounting engine.

</details>

---

## License

Released under the [MIT License](./LICENSE). Issues and Pull Requests are welcome.
