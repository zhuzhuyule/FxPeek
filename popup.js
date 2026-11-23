(function () {
  'use strict';

  const FXC = globalThis.FXCurrencies;
  const FXS = globalThis.FXStorage;
  const FXP = globalThis.FXParser;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- v1.5.1 首帧零闪烁弹窗尺寸同步与拖拽状态 ----------
  let isExtensionPopup = false;
  try {
    if (typeof chrome !== 'undefined' && chrome.extension && typeof chrome.extension.getViews === 'function') {
      isExtensionPopup = chrome.extension.getViews({ type: 'popup' }).includes(window);
    }
  } catch (_) {
    isExtensionPopup = false;
  }

  const resizeState = {
    width: FXS.DEFAULT_POPUP_WIDTH,
    height: FXS.DEFAULT_POPUP_HEIGHT,
    hasSavedSize: false,
    userAdjusted: false,
    dragging: false,
    dir: null,
    pointerId: null,
    activeHandle: null,
    startScreenX: 0,
    startScreenY: 0,
    startW: FXS.DEFAULT_POPUP_WIDTH,
    startH: FXS.DEFAULT_POPUP_HEIGHT,
    hudFadeTimer: null,
    hudHideTimer: null
  };

  function isRawPopupSizeValid(raw) {
    if (!raw || typeof raw !== 'object') return false;
    return Number.isFinite(Number(raw.width)) && Number.isFinite(Number(raw.height));
  }

  function readLocalPopupSize() {
    try {
      const str = window.localStorage.getItem(FXS.KEYS.POPUP_SIZE);
      if (!str) return null;
      const parsed = JSON.parse(str);
      if (!isRawPopupSizeValid(parsed)) return null;
      return FXS.sanitizePopupSize(parsed);
    } catch (_) {
      return null;
    }
  }

  function writeLocalPopupSize(size) {
    try {
      const clean = FXS.sanitizePopupSize(size);
      window.localStorage.setItem(FXS.KEYS.POPUP_SIZE, JSON.stringify(clean));
    } catch (_) {
      // ignore localStorage restriction
    }
  }

  function syncBodySizeBands(width, height) {
    if (!document.body) return;
    document.body.dataset.popupWBand = width <= 419 ? 'compact' : 'wide';
    if (height <= 500) {
      document.body.dataset.popupHBand = 'short';
    } else if (height >= 580) {
      document.body.dataset.popupHBand = 'xtall';
    } else if (height >= 556) {
      document.body.dataset.popupHBand = 'tall';
    } else {
      document.body.dataset.popupHBand = 'normal';
    }
  }

  function applyPopupSize(width, height) {
    const clean = FXS.sanitizePopupSize({ width, height });
    resizeState.width = clean.width;
    resizeState.height = clean.height;
    document.documentElement.style.setProperty('--fx-popup-w', `${clean.width}px`);
    document.documentElement.style.setProperty('--fx-popup-h', `${clean.height}px`);
    syncBodySizeBands(clean.width, clean.height);
    return clean;
  }

  function syncStandaloneTestViewportIfNeeded() {
    if (isExtensionPopup || resizeState.hasSavedSize || resizeState.userAdjusted) return;
    const vw = Math.round(window.innerWidth || 0);
    const vh = Math.round(window.innerHeight || 0);
    if (vw >= 360 && vw <= FXS.MAX_POPUP_WIDTH && vh >= 420 && vh <= FXS.MAX_POPUP_HEIGHT) {
      applyPopupSize(vw, vh);
    } else {
      applyPopupSize(FXS.DEFAULT_POPUP_WIDTH, FXS.DEFAULT_POPUP_HEIGHT);
    }
  }

  function getPopupViewportSize() {
    const docW = document.documentElement.clientWidth || resizeState.width || FXS.DEFAULT_POPUP_WIDTH;
    const docH = document.documentElement.clientHeight || resizeState.height || FXS.DEFAULT_POPUP_HEIGHT;
    const winW = window.innerWidth || docW;
    const winH = window.innerHeight || docH;
    return {
      vw: Math.min(docW, winW),
      vh: Math.min(docH, winH)
    };
  }

  // DOMContentLoaded 之前立即同步注入尺寸变量，杜绝首帧闪烁
  const initialLocalPopupSize = readLocalPopupSize();
  if (initialLocalPopupSize) {
    resizeState.hasSavedSize = true;
    applyPopupSize(initialLocalPopupSize.width, initialLocalPopupSize.height);
  } else {
    applyPopupSize(FXS.DEFAULT_POPUP_WIDTH, FXS.DEFAULT_POPUP_HEIGHT);
    syncStandaloneTestViewportIfNeeded();
  }

  // ---------- 核心运行时状态 ----------
  let rates = Object.assign({}, FXC.FALLBACK.rates);
  let rateDate = FXC.FALLBACK.date;
  let rateFetchedAt = 0;
  let rateProvider = 'fallback';
  let staleCodes = [];
  let rateSource = 'fallback'; // 'fallback' | 'cache' | 'live'

  let currency = 'USD';
  let targetCurrency = 'CNY';
  let amount = 100;
  let amountInputText = '100';

  let quickRows = FXS.DEFAULT_QUICK_ROWS;
  let popularOrder = FXC.DEFAULT_POPULAR_ORDER.slice();

  let recentHistory = [];
  let customAmounts = FXC.DEFAULT_COMMON_AMOUNTS.slice();
  let isAddingAmount = false;
  let ratesSearchKeyword = '';

  // 刷新状态机：idle | loading | cooldown | error
  let refreshState = 'idle';
  let refreshCooldownTimer = null;
  let refreshSuccessTimer = null;

  // 最近转化写入防抖与 4 秒撤销状态
  let inputHistoryTimer = null;
  let currencyHistoryTimer = null;
  let pendingHistoryDirty = false;
  let undoState = null; // { snapshot: RecentRecordV15[], message: string }
  let undoRecentTimer = null;

  // Toast & 复制反馈 & 同步提示
  let toastTimer = null;
  let copyTimer = null;
  let syncNoticeTimer = null;

  // 选币弹层状态机 (#fxCurrencyPicker)
  const pickerState = {
    open: false,
    mode: 'source', // 'source' | 'target'
    triggerEl: null,
    query: '',
    activeIndex: -1,
    visibleCodes: [],
    optionEls: [],
    isComposing: false,
    lastCompositionEndAt: 0,
    lastPointerX: null,
    lastPointerY: null
  };

  // 行数速选气泡状态 (#fxRowsPopover)
  const rowsPopoverState = {
    open: false
  };

  // 排序浮层状态 (#fxSortSheet)
  const sortState = {
    open: false,
    query: '',
    dragCode: null
  };

  // Hover 走势 Popover 状态 (#fxTrendPopover)
  const trendState = {
    open: false,
    itemKey: null,
    anchorEl: null,
    enterTimer: null,
    leaveTimer: null,
    skeletonTimer: null,
    requestSeq: 0,
    pinnedByClick: false
  };

  const $ = (id) => document.getElementById(id);

  // ---------- 通用辅助 ----------
  function showToast(message, variant, durationMs) {
    const el = $('fxToast');
    if (!el) return;
    el.textContent = message;
    el.className = 'fx-toast' + (variant ? ` is-${variant}` : '');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
      toastTimer = null;
    }, durationMs || 2200);
  }

  function applySymBadge(el, symbol) {
    if (!el) return;
    el.textContent = symbol;
    el.dataset.symLen = FXC.symLenTier(symbol);
  }

  function setFlagSlot(slotEl, code) {
    if (!slotEl) return;
    slotEl.textContent = '';
    slotEl.appendChild(FXC.createFlagEl(document, code));
  }

  function createSvgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      const keys = Object.keys(attrs);
      for (let i = 0; i < keys.length; i++) {
        el.setAttribute(keys[i], String(attrs[keys[i]]));
      }
    }
    return el;
  }

  function createGlobeSvg(size) {
    const s = String(size || 13);
    const svg = createSvgEl('svg', {
      viewBox: '0 0 16 16',
      width: s,
      height: s,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.45',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    svg.appendChild(createSvgEl('circle', { cx: '8', cy: '8', r: '6' }));
    svg.appendChild(createSvgEl('path', { d: 'M2 8h12' }));
    svg.appendChild(createSvgEl('ellipse', { cx: '8', cy: '8', rx: '2.6', ry: '6' }));
    return svg;
  }

  function createCheckSvg() {
    const svg = createSvgEl('svg', {
      viewBox: '0 0 16 16',
      width: '14',
      height: '14',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.1',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    svg.appendChild(createSvgEl('path', { d: 'M3.2 8.4l3.1 3.1 6.5-6.8' }));
    return svg;
  }

  function createPinSvg(isPinned) {
    const svg = createSvgEl('svg', {
      viewBox: '0 0 16 16',
      width: '12',
      height: '12',
      fill: isPinned ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': '1.45',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    svg.appendChild(createSvgEl('path', { d: 'M5.5 2.5h5l-.8 3.6 1.8 2v1.2H4.5V8.1l1.8-2-.8-3.6z' }));
    svg.appendChild(createSvgEl('path', { d: 'M8 9.3v4.2' }));
    return svg;
  }

  function createDirectionSvg(dir) {
    const svg = createSvgEl('svg', {
      viewBox: '0 0 10 10',
      width: '10',
      height: '10',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.6',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    if (dir === 'up') {
      svg.appendChild(createSvgEl('path', { d: 'M2.2 7.8L7.8 2.2M7.8 2.2H3.8M7.8 2.2V6.2' }));
    } else if (dir === 'down') {
      svg.appendChild(createSvgEl('path', { d: 'M2.2 2.2L7.8 7.8M7.8 7.8H3.8M7.8 7.8V3.8' }));
    } else {
      svg.appendChild(createSvgEl('path', { d: 'M2 5H8' }));
    }
    return svg;
  }

  function createGripSvg() {
    const svg = createSvgEl('svg', {
      viewBox: '0 0 12 16',
      width: '10',
      height: '14',
      fill: 'currentColor',
      'aria-hidden': 'true'
    });
    const coords = [
      [3.5, 3.5], [8.5, 3.5],
      [3.5, 8], [8.5, 8],
      [3.5, 12.5], [8.5, 12.5]
    ];
    for (let i = 0; i < coords.length; i++) {
      svg.appendChild(createSvgEl('circle', { cx: coords[i][0], cy: coords[i][1], r: '1.15' }));
    }
    return svg;
  }

  /**
   * 纯 DOM API 安全搜索关键词高亮（标准 TextNode + <mark class="fx-match-hl">）
   */
  function appendHighlightedText(parentEl, text, rawQuery) {
    parentEl.textContent = '';
    const str = String(text == null ? '' : text);
    const q = String(rawQuery == null ? '' : rawQuery).trim();
    if (!q) {
      parentEl.appendChild(document.createTextNode(str));
      return;
    }

    const lowerStr = str.toLowerCase();
    const lowerQ = q.toLowerCase();
    let cursor = 0;
    let idx = lowerStr.indexOf(lowerQ, cursor);
    if (idx === -1) {
      parentEl.appendChild(document.createTextNode(str));
      return;
    }

    while (idx !== -1) {
      if (idx > cursor) {
        parentEl.appendChild(document.createTextNode(str.slice(cursor, idx)));
      }
      const mark = document.createElement('mark');
      mark.className = 'fx-match-hl';
      mark.textContent = str.slice(idx, idx + q.length);
      parentEl.appendChild(mark);
      cursor = idx + q.length;
      idx = lowerStr.indexOf(lowerQ, cursor);
    }

    if (cursor < str.length) {
      parentEl.appendChild(document.createTextNode(str.slice(cursor)));
    }
  }

  // ---------- 相对 Pin 涨跌计算与双档格式化 ----------
  function computePinDelta(item) {
    const liveRate = FXC.getExchangeRate(rates, item.from, item.to);
    const baseRate = Number(item.pinnedRate);
    if (!Number.isFinite(baseRate) || baseRate <= 0 || !Number.isFinite(liveRate) || liveRate <= 0) {
      return {
        dir: 'flat',
        deltaPct: 0,
        deltaAmount: 0,
        liveRate,
        baseRate: liveRate,
        compactText: '0.0%',
        preciseText: '0.00%',
        tooltipText: '较固定时汇率持平（变动 < 0.01%）'
      };
    }

    const deltaPct = ((liveRate - baseRate) / baseRate) * 100;
    const absPct = Math.abs(deltaPct);
    const deltaAmount = item.amount * (liveRate - baseRate);
    const toCur = FXC.findCurrency(item.to);
    const fmtDiffAmt = FXC.fmtAmount(Math.abs(deltaAmount), toCur.decimals);

    let dir = 'flat';
    if (deltaPct >= 0.01) dir = 'up';
    else if (deltaPct <= -0.01) dir = 'down';

    // 行内 56px 胶囊紧凑格式
    let compactText = '0.0%';
    if (dir !== 'flat') {
      const sign = dir === 'up' ? '+' : '-';
      if (absPct < 0.1) {
        compactText = '<0.1%';
      } else if (absPct < 10) {
        compactText = `${sign}${absPct.toFixed(1)}%`;
      } else if (absPct < 100) {
        compactText = `${sign}${Math.round(absPct)}%`;
      } else {
        compactText = `${sign}99%+`;
      }
    }

    // Popover & Tooltip 统一 2 位小数且强制带正负号
    let preciseText = '0.00%';
    if (dir === 'up') preciseText = `+${absPct.toFixed(2)}%`;
    else if (dir === 'down') preciseText = `-${absPct.toFixed(2)}%`;

    let tooltipText;
    if (dir === 'up') {
      tooltipText = `较固定时汇率上升 +${absPct.toFixed(2)}%（折算增加 +${toCur.symbol}${fmtDiffAmt}）`;
    } else if (dir === 'down') {
      tooltipText = `较固定时汇率下降 -${absPct.toFixed(2)}%（折算减少 -${toCur.symbol}${fmtDiffAmt}）`;
    } else {
      tooltipText = '较固定时汇率持平（变动 < 0.01%）';
    }
    if (item.pinnedRateSource === 'fallback') {
      tooltipText += '（固定基准来自离线备用汇率）';
    }

    return {
      dir,
      deltaPct,
      deltaAmount,
      liveRate,
      baseRate,
      compactText,
      preciseText,
      tooltipText
    };
  }

  // ---------- 存储同步 ----------
  function persistLastSelection(source, syncConsumed) {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return;
    FXS.safeStorageSetWithQuotaGuard({
      [FXS.KEYS.LAST]: {
        amount,
        currency,
        timestamp: Date.now(),
        source: source || 'popup',
        syncConsumed: syncConsumed !== undefined ? syncConsumed : true
      }
    });
  }

  function persistTargetCurrency() {
    FXS.safeStorageSetWithQuotaGuard({
      [FXS.KEYS.TARGET]: targetCurrency
    });
  }

  function persistQuickRows() {
    FXS.safeStorageSetWithQuotaGuard({
      [FXS.KEYS.QUICK_ROWS]: quickRows
    });
  }

  function persistPopularOrder() {
    FXS.safeStorageSetWithQuotaGuard({
      [FXS.KEYS.POPULAR_ORDER]: popularOrder
    });
  }

  async function recordSinglePinSnapshot(fromCode, toCode, rateVal, dayKey) {
    try {
      const pairKey = FXS.makePairKey(fromCode, toCode);
      const stored = await FXS.safeStorageGet([FXS.KEYS.PIN_SNAPSHOTS]);
      const activePairs = new Set(
        recentHistory.filter((r) => r.pinned).map((r) => FXS.makePairKey(r.from, r.to))
      );
      activePairs.add(pairKey);
      const nextSnapshots = FXS.upsertPinSnapshotPoint(
        stored[FXS.KEYS.PIN_SNAPSHOTS],
        pairKey,
        dayKey,
        rateVal,
        activePairs
      );
      await FXS.safeStorageSetWithQuotaGuard(
        { [FXS.KEYS.PIN_SNAPSHOTS]: nextSnapshots },
        { activePinnedPairs: activePairs }
      );
    } catch (e) {
      // 静默捕获
    }
  }

  function clearUndoState() {
    if (undoRecentTimer) {
      clearTimeout(undoRecentTimer);
      undoRecentTimer = null;
    }
    undoState = null;
  }

  function triggerUndoWindow(snapshot, message) {
    clearUndoState();
    undoState = { snapshot: snapshot.slice(), message };
    undoRecentTimer = setTimeout(() => {
      undoState = null;
      undoRecentTimer = null;
      renderRecentHistory();
    }, 4000);
  }

  function commitRecentRecord(amt, fromCode, toCode) {
    if (!Number.isFinite(amt) || amt <= 0 || amt > FXS.MAX_AMOUNT) return;
    if (!fromCode || !toCode || fromCode === toCode) return;
    clearUndoState();
    recentHistory = FXS.upsertRecentHistory(recentHistory, {
      amount: amt,
      from: fromCode,
      to: toCode,
      updatedAt: Date.now()
    });
    pendingHistoryDirty = false;
    FXS.safeSetRecentHistory(recentHistory);
    renderRecentHistory();
  }

  function scheduleInputHistory() {
    pendingHistoryDirty = true;
    if (inputHistoryTimer) clearTimeout(inputHistoryTimer);
    inputHistoryTimer = setTimeout(() => {
      inputHistoryTimer = null;
      if (pendingHistoryDirty) {
        commitRecentRecord(amount, currency, targetCurrency);
      }
    }, 1000);
  }

  function scheduleCurrencyHistory() {
    pendingHistoryDirty = true;
    if (currencyHistoryTimer) clearTimeout(currencyHistoryTimer);
    currencyHistoryTimer = setTimeout(() => {
      currencyHistoryTimer = null;
      if (pendingHistoryDirty) {
        commitRecentRecord(amount, currency, targetCurrency);
      }
    }, 600);
  }

  function flushPendingHistory() {
    if (inputHistoryTimer) {
      clearTimeout(inputHistoryTimer);
      inputHistoryTimer = null;
    }
    if (currencyHistoryTimer) {
      clearTimeout(currencyHistoryTimer);
      currencyHistoryTimer = null;
    }
    if (pendingHistoryDirty) {
      commitRecentRecord(amount, currency, targetCurrency);
    }
  }

  // ---------- 后台通信（每日自然日缓存 + 强制刷新 + FX_GET_HISTORY） ----------
  function sendBgMessage(payload) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage(payload, (res) => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false, error: chrome.runtime.lastError.message });
              return;
            }
            resolve(res || { ok: false, error: 'Empty response' });
          });
          return;
        }
      } catch (e) {
        resolve({ ok: false, error: String(e) });
        return;
      }
      resolve({ ok: false, error: 'Runtime unavailable' });
    });
  }

  function applyCacheObject(cache, sourceLabel) {
    if (!FXS.isCacheUsable(cache)) return false;
    rates = Object.assign({}, FXC.FALLBACK.rates, cache.rates, { USD: 1.0 });
    rateDate = cache.date || FXC.FALLBACK.date;
    rateFetchedAt = cache.fetchedAt || Date.now();
    rateProvider = cache.provider || 'open-er-api';
    staleCodes = Array.isArray(cache.staleCodes) ? cache.staleCodes : [];
    rateSource = sourceLabel || 'cache';
    return true;
  }

  function setRefreshBtnVisual(mode) {
    const btn = $('refreshBtn');
    if (!btn) return;
    btn.classList.toggle('is-loading', mode === 'loading');
    btn.classList.toggle('is-success', mode === 'success');
    btn.disabled = mode === 'loading';
  }

  async function ensureDailyRatesInBackground() {
    if (refreshState === 'loading') return;
    refreshState = 'loading';
    setRefreshBtnVisual('loading');

    const res = await sendBgMessage({ type: 'FX_ENSURE_DAILY', trigger: 'popup-daily' });
    if (res && res.ok && res.cache) {
      applyCacheObject(res.cache, res.fromCache ? 'cache' : 'live');
      refreshState = 'idle';
      setRefreshBtnVisual('idle');
      renderAll({ flashRecentRates: !res.fromCache });
    } else {
      refreshState = 'idle';
      setRefreshBtnVisual('idle');
      renderFooter();
    }
  }

  async function handleForceRefreshClick() {
    if (refreshState === 'loading') return;
    if (refreshState === 'cooldown') {
      showToast('已是最新汇率', '', 1600);
      return;
    }

    refreshState = 'loading';
    setRefreshBtnVisual('loading');

    const res = await sendBgMessage({ type: 'FX_REFRESH_FORCE' });
    if (res && res.ok && res.cache) {
      applyCacheObject(res.cache, 'live');
      renderAll({ flashRecentRates: true });

      refreshState = 'cooldown';
      setRefreshBtnVisual('success');
      if (refreshSuccessTimer) clearTimeout(refreshSuccessTimer);
      refreshSuccessTimer = setTimeout(() => {
        setRefreshBtnVisual('idle');
        refreshSuccessTimer = null;
      }, 1000);

      if (refreshCooldownTimer) clearTimeout(refreshCooldownTimer);
      refreshCooldownTimer = setTimeout(() => {
        if (refreshState === 'cooldown') refreshState = 'idle';
        refreshCooldownTimer = null;
      }, 3000);

      showToast('汇率已更新', '', 1600);
    } else {
      refreshState = 'error';
      setRefreshBtnVisual('idle');
      showToast('刷新失败，已保留当前汇率（点击可重试）', 'warn', 3500);
      setTimeout(() => {
        if (refreshState === 'error') refreshState = 'idle';
      }, 3500);
    }
  }

  // ---------- 1~6 行快捷网格控制与行数速选气泡 (#fxRowsPopover) ----------
  function setQuickRows(nextRows, persist) {
    const clamped = FXS.resolveQuickRows(nextRows);
    quickRows = clamped;
    document.body.dataset.quickRows = String(quickRows);

    if (persist) {
      persistQuickRows();
    }

    renderRowsStepper();
    buildQuickGrid();
    renderFocusCards();
    renderCommonAmounts();
    if (sortState.open) {
      renderSortSheet();
    }
  }

  function renderRowsStepper() {
    const decBtn = $('rowsDecBtn');
    const valBtn = $('rowsValBtn');
    const incBtn = $('rowsIncBtn');
    if (decBtn) decBtn.disabled = quickRows <= FXS.MIN_QUICK_ROWS;
    if (incBtn) incBtn.disabled = quickRows >= FXS.MAX_QUICK_ROWS;
    if (valBtn) valBtn.textContent = `${quickRows}行 ▾`;
  }

  function positionRowsPopover() {
    const pop = $('fxRowsPopover');
    const anchor = $('rowsValBtn');
    if (!pop || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const { vw } = getPopupViewportSize();
    const popW = pop.offsetWidth || 158;
    const left = Math.max(8, Math.min(Math.round(rect.left + rect.width / 2 - popW / 2), vw - popW - 8));
    const top = Math.round(rect.bottom + 4);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function openRowsPopover() {
    const pop = $('fxRowsPopover');
    const anchor = $('rowsValBtn');
    if (!pop || !anchor) return;
    closeTrendPopoverImmediate();

    pop.textContent = '';
    for (let r = 1; r <= 6; r++) {
      const cnt = FXC.getVisibleQuickCount(r);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-rows-opt' + (r === quickRows ? ' active' : '');
      btn.setAttribute('role', 'menuitemradio');
      btn.setAttribute('aria-checked', r === quickRows ? 'true' : 'false');
      btn.textContent = String(r);
      btn.title = r === 6
        ? '6 行（全部 35 个币种 + 搜索）'
        : `${r} 行（${cnt} 个常用币种 + 更多）`;
      btn.addEventListener('click', () => {
        setQuickRows(r, true);
        closeRowsPopover();
        anchor.focus();
      });
      pop.appendChild(btn);
    }

    pop.hidden = false;
    positionRowsPopover();
    rowsPopoverState.open = true;
    anchor.setAttribute('aria-expanded', 'true');
  }

  function closeRowsPopover() {
    if (!rowsPopoverState.open) return;
    rowsPopoverState.open = false;
    const pop = $('fxRowsPopover');
    const anchor = $('rowsValBtn');
    if (pop) pop.hidden = true;
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
  }

  // ---------- 6 列融合快捷网格 ----------
  function buildQuickGrid() {
    const grid = $('currencyGrid');
    if (!grid) return;
    grid.textContent = '';

    const visibleCount = FXC.getVisibleQuickCount(quickRows);
    const visibleCodes = popularOrder.slice(0, visibleCount);
    const visibleSet = new Set(visibleCodes);

    for (let i = 0; i < visibleCodes.length; i++) {
      const code = visibleCodes[i];
      const c = FXC.findCurrency(code);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-qtile' + (c.code === currency ? ' active' : '');
      btn.dataset.code = c.code;
      btn.title = `${c.symbol} ${c.code} ${c.name}`;

      const topRow = document.createElement('span');
      topRow.className = 'fx-qtile-top';
      topRow.appendChild(FXC.createFlagEl(document, c.code));

      const codeEl = document.createElement('span');
      codeEl.className = 'fx-qtile-code';
      codeEl.textContent = c.code;
      topRow.appendChild(codeEl);

      const symEl = document.createElement('span');
      symEl.className = 'fx-qtile-sym';
      applySymBadge(symEl, c.symbol);

      btn.appendChild(topRow);
      btn.appendChild(symEl);

      btn.addEventListener('click', () => {
        selectSourceCurrency(c.code, true);
      });

      grid.appendChild(btn);
    }

    // 第 6R 格尾格：1~5 行 -> more (+N / 更多)，6 行满载 35 币种 -> search (35 / 搜索)
    const isFull = quickRows === 6;
    const remaining = Math.max(0, FXC.ALL_CURRENCIES.length - visibleCount);
    const isExtended = !isFull && !visibleSet.has(currency);

    const tailBtn = document.createElement('button');
    tailBtn.type = 'button';
    tailBtn.id = 'quickMoreBtn';
    tailBtn.className = 'fx-qtile fx-qtile-tail' + (isExtended ? ' is-extended-active' : '');
    tailBtn.dataset.tailMode = isFull ? 'search' : 'more';
    tailBtn.setAttribute('aria-haspopup', 'listbox');
    tailBtn.setAttribute('aria-expanded', 'false');
    tailBtn.setAttribute('aria-controls', 'fxCurrencyPicker');

    const tailTop = document.createElement('span');
    tailTop.className = 'fx-qtile-tail-top';
    tailTop.appendChild(createGlobeSvg(13));

    const tailTopText = document.createElement('span');
    if (isFull) {
      tailTopText.textContent = String(FXC.ALL_CURRENCIES.length);
    } else if (isExtended) {
      tailTopText.textContent = currency;
    } else {
      tailTopText.textContent = `+${remaining}`;
    }
    tailTop.appendChild(tailTopText);

    const tailSub = document.createElement('span');
    tailSub.className = 'fx-qtile-tail-sub';
    tailSub.textContent = isFull ? '搜索' : '更多';

    tailBtn.title = isFull
      ? '打开全部 35 种货币快速搜索'
      : (isExtended
        ? `当前已选：${FXC.symbolOf(currency)} ${currency} ${FXC.nameOf(currency)}（点击查看全部 35 种货币）`
        : `查看其余 ${remaining} 种货币`);

    tailBtn.appendChild(tailTop);
    tailBtn.appendChild(tailSub);

    tailBtn.addEventListener('click', () => {
      openCurrencyPicker('source', tailBtn);
    });

    grid.appendChild(tailBtn);
  }

  function updateQuickGridActiveState() {
    const grid = $('currencyGrid');
    if (!grid) return;

    const visibleCount = FXC.getVisibleQuickCount(quickRows);
    const visibleSet = new Set(popularOrder.slice(0, visibleCount));
    const isFull = quickRows === 6;

    const tiles = grid.querySelectorAll('.fx-qtile:not(.fx-qtile-tail)');
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      tile.classList.toggle('active', tile.dataset.code === currency);
    }

    const tailBtn = $('quickMoreBtn');
    if (tailBtn) {
      const isExtended = !isFull && !visibleSet.has(currency);
      tailBtn.classList.toggle('is-extended-active', isExtended);
      const topSpan = tailBtn.querySelector('.fx-qtile-tail-top span');
      if (topSpan) {
        if (isFull) {
          topSpan.textContent = String(FXC.ALL_CURRENCIES.length);
        } else if (isExtended) {
          topSpan.textContent = currency;
        } else {
          topSpan.textContent = `+${Math.max(0, FXC.ALL_CURRENCIES.length - visibleCount)}`;
        }
      }
      tailBtn.title = isFull
        ? '打开全部 35 种货币快速搜索'
        : (isExtended
          ? `当前已选：${FXC.symbolOf(currency)} ${currency} ${FXC.nameOf(currency)}（点击查看全部 35 种货币）`
          : `查看其余 ${Math.max(0, FXC.ALL_CURRENCIES.length - visibleCount)} 种货币`);
    }
  }

  // ---------- 4 档字号自适应（输入框 & 结果区） ----------
  function applyAmountInputTier(text) {
    const inputEl = $('amountInput');
    if (!inputEl) return;
    const len = String(text || '').length;
    inputEl.classList.toggle('is-med', len >= 8 && len <= 10);
    inputEl.classList.toggle('is-long', len >= 11 && len <= 13);
    inputEl.classList.toggle('is-xlong', len >= 14);
  }

  function applyResultValueTier(formatted) {
    const valEl = $('resultValue');
    if (!valEl) return;
    const len = String(formatted || '').length;
    valEl.classList.toggle('is-long', len >= 10 && len <= 12);
    valEl.classList.toggle('is-xlong', len >= 13 && len <= 16);
    valEl.classList.toggle('is-xxlong', len >= 17);
  }

  // ---------- 渲染融合源区输入行 + 目标单行大区间 + 汇率一览目标钮 ----------
  function renderFocusCards() {
    const srcCur = FXC.findCurrency(currency);
    const tgtCur = FXC.findCurrency(targetCurrency);

    applySymBadge($('sourceSymBadge'), srcCur.symbol);
    setFlagSlot($('sourceFlagSlot'), srcCur.code);
    $('sourceCodeText').textContent = srcCur.code;
    $('sourceNameText').textContent = srcCur.name;
    applyAmountInputTier(amountInputText);

    // 目标大区间左侧胶囊
    setFlagSlot($('targetFlagSlot'), tgtCur.code);
    applySymBadge($('targetSymBadge'), tgtCur.symbol);
    $('targetCurCode').textContent = tgtCur.code;
    const targetBtn = $('targetCurBtn');
    if (targetBtn) {
      targetBtn.title = `目标货币：${tgtCur.symbol} ${tgtCur.code} ${tgtCur.name}（点击切换）`;
    }

    // 汇率一览 Tab 顶部目标基准钮同步
    setFlagSlot($('ratesTargetFlagSlot'), tgtCur.code);
    applySymBadge($('ratesTargetSym'), tgtCur.symbol);
    const ratesTgtCode = $('ratesTargetCode');
    if (ratesTgtCode) ratesTgtCode.textContent = tgtCur.code;
    const ratesTgtBtn = $('ratesTargetBtn');
    if (ratesTgtBtn) {
      ratesTgtBtn.title = `目标基准：${tgtCur.symbol} ${tgtCur.code} ${tgtCur.name}（点击切换）`;
    }

    $('resultLabel').textContent = `约合${tgtCur.name}`;

    const valEl = $('resultValue');
    const copyBtn = $('copyResultBtn');
    const rateEl = $('rateLine');

    const isEmpty = amountInputText.trim() === '';
    const isSame = currency === targetCurrency;

    if (isEmpty || !Number.isFinite(amount)) {
      valEl.textContent = '—';
      valEl.classList.remove('is-long', 'is-xlong', 'is-xxlong');
      copyBtn.disabled = true;
      delete copyBtn.dataset.copyVal;
    } else {
      const converted = isSame ? amount : FXC.convertAmount(rates, amount, currency, targetCurrency);
      const formatted = FXC.fmtAmount(converted, tgtCur.decimals);
      valEl.textContent = formatted;
      valEl.title = `${tgtCur.symbol} ${formatted} ${tgtCur.code}`;
      applyResultValueTier(formatted);
      copyBtn.disabled = false;
      copyBtn.dataset.copyVal = formatted;
    }

    if (isSame) {
      rateEl.textContent = '源与目标币种相同（1:1）';
    } else {
      const oneRate = FXC.getExchangeRate(rates, currency, targetCurrency);
      const isStalePair = staleCodes.includes(currency) || staleCodes.includes(targetCurrency);
      rateEl.textContent = `1 ${currency} = ${FXC.fmtRate(oneRate)} ${targetCurrency}` + (isStalePair ? ' · 缓存' : '');
    }

    updateQuickGridActiveState();
  }

  // ---------- 渲染最近转化（6 Pin + 6 普通 LRU + 涨跌胶囊） ----------
  function renderRecentHistory(opts) {
    const emptyBar = $('recentEmptyBar');
    const undoBar = $('recentUndoBar');
    const undoText = $('recentUndoText');
    const content = $('recentContent');
    const listEl = $('recentList');
    const titleEl = $('recentTitle');
    const clearBtn = $('clearRecentBtn');

    if (undoState) {
      undoBar.hidden = false;
      if (undoText) undoText.textContent = undoState.message;
    } else {
      undoBar.hidden = true;
    }

    if (recentHistory.length === 0) {
      emptyBar.hidden = Boolean(undoState);
      content.hidden = true;
      closeTrendPopoverImmediate();
      return;
    }

    emptyBar.hidden = true;
    content.hidden = false;

    const pinnedItems = recentHistory.filter((item) => item.pinned);
    const unpinnedItems = recentHistory.filter((item) => !item.pinned);

    if (pinnedItems.length > 0 && unpinnedItems.length > 0) {
      titleEl.textContent = `最近转化 (固定 ${pinnedItems.length} · 最近 ${unpinnedItems.length})`;
    } else if (pinnedItems.length > 0) {
      titleEl.textContent = `最近转化 (固定 ${pinnedItems.length})`;
    } else {
      titleEl.textContent = `最近转化 (${unpinnedItems.length})`;
    }

    // E10：全 Pin（未固定数 === 0）时隐藏并禁用清空按钮
    if (clearBtn) {
      clearBtn.hidden = unpinnedItems.length === 0;
      clearBtn.disabled = unpinnedItems.length === 0;
    }

    const flashRates = Boolean(opts && opts.flashRecentRates);
    listEl.textContent = '';

    const appendRow = (item) => {
      const fromCur = FXC.findCurrency(item.from);
      const toCur = FXC.findCurrency(item.to);
      const liveConverted = FXC.convertAmount(rates, item.amount, item.from, item.to);
      const fromDigits = Number.isInteger(item.amount)
        ? 0
        : Math.min(2, (String(item.amount).split('.')[1] || '').length);
      const formattedFrom = FXC.fmtAmount(item.amount, fromDigits);
      const formattedTo = FXC.fmtAmount(liveConverted, toCur.decimals);

      const row = document.createElement('div');
      row.className = 'fx-recent-row' + (item.pinned ? ' is-pinned' : '');
      row.dataset.key = item.key;
      row.setAttribute('role', 'listitem');
      row.tabIndex = 0;
      row.title = `点击回填：${fromCur.symbol}${formattedFrom} (${item.from}) → ${toCur.symbol}${formattedTo} (${item.to})`;

      // Col 1: Pin 按钮
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'fx-recent-pin' + (item.pinned ? ' is-pinned' : '');
      pinBtn.title = item.pinned ? '取消固定' : '固定此转化记录（最多 6 条）';
      pinBtn.setAttribute('aria-label', item.pinned ? '取消固定此转化记录' : '固定此转化记录');
      pinBtn.setAttribute('aria-pressed', item.pinned ? 'true' : 'false');
      pinBtn.appendChild(createPinSvg(item.pinned));
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePinRecentItem(item);
      });

      // Col 2: 源金额
      const srcWrap = document.createElement('span');
      srcWrap.className = 'fx-recent-src';
      srcWrap.appendChild(FXC.createFlagEl(document, item.from));
      const srcText = document.createElement('span');
      srcText.className = 'fx-recent-src-text';
      srcText.textContent = `${fromCur.symbol}${formattedFrom}`;
      srcWrap.appendChild(srcText);

      // Col 3: 箭头
      const arrow = document.createElement('span');
      arrow.className = 'fx-recent-arrow';
      arrow.textContent = '→';
      arrow.setAttribute('aria-hidden', 'true');

      // Col 4: 实时目标折算价（未 Pin 行自动跨 4/6 列）
      const dstWrap = document.createElement('span');
      dstWrap.className = 'fx-recent-dst' + (flashRates ? ' is-rate-updated' : '');
      dstWrap.title = `${toCur.symbol}${formattedTo} (${item.to})`;
      dstWrap.appendChild(FXC.createFlagEl(document, item.to));
      const dstText = document.createElement('span');
      dstText.className = 'fx-recent-dst-text';
      dstText.textContent = `${toCur.symbol}${formattedTo}`;
      dstWrap.appendChild(dstText);

      if (flashRates) {
        setTimeout(() => dstWrap.classList.remove('is-rate-updated'), 300);
      }

      row.appendChild(pinBtn);
      row.appendChild(srcWrap);
      row.appendChild(arrow);
      row.appendChild(dstWrap);

      // Col 5: 仅 Pin 行渲染 56px 涨跌胶囊（Hover 150ms -> SVG 走势 Popover）
      if (item.pinned) {
        const delta = computePinDelta(item);
        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = `fx-delta-badge is-${delta.dir}`;
        badge.dataset.key = item.key;
        badge.title = delta.tooltipText;
        badge.setAttribute('aria-label', `${item.from} 兑 ${item.to} ${delta.tooltipText}，悬停或按回车查看走势`);
        badge.appendChild(createDirectionSvg(delta.dir));

        const pctSpan = document.createElement('span');
        pctSpan.textContent = delta.compactText;
        badge.appendChild(pctSpan);

        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          if (trendState.open && trendState.itemKey === item.key && trendState.pinnedByClick) {
            closeTrendPopoverImmediate();
          } else {
            openTrendPopover(item, badge, { immediate: true, pinnedByClick: true });
          }
        });

        badge.addEventListener('mouseenter', () => {
          scheduleTrendPopoverOpen(item, badge);
        });

        badge.addEventListener('mouseleave', () => {
          cancelPendingTrendEnter();
          scheduleTrendPopoverClose();
        });

        badge.addEventListener('focus', () => {
          // 键盘焦点直达时展示 Popover
          if (badge.matches && badge.matches(':focus-visible')) {
            openTrendPopover(item, badge, { immediate: true, pinnedByClick: false });
          }
        });

        badge.addEventListener('blur', () => {
          scheduleTrendPopoverClose();
        });

        badge.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (trendState.open && trendState.itemKey === item.key) {
              closeTrendPopoverImmediate();
            } else {
              openTrendPopover(item, badge, { immediate: true, pinnedByClick: true });
            }
          } else if (e.key === 'Escape' && trendState.open) {
            e.preventDefault();
            e.stopPropagation();
            closeTrendPopoverImmediate();
          }
        });

        row.appendChild(badge);
      }

      // Col 6: 删除按钮
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'fx-recent-del';
      delBtn.textContent = '×';
      delBtn.title = item.pinned ? '删除此固定记录（4 秒内可撤销）' : '删除此记录';
      delBtn.setAttribute('aria-label', item.pinned ? '删除此固定记录' : '删除此记录');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (trendState.open && trendState.itemKey === item.key) {
          closeTrendPopoverImmediate();
        }
        const prevSnapshot = recentHistory.slice();
        const wasPinned = item.pinned;
        recentHistory = FXS.removeRecentHistory(recentHistory, item.key);
        FXS.safeSetRecentHistory(recentHistory);
        if (wasPinned) {
          triggerUndoWindow(prevSnapshot, '已删除固定记录');
        }
        renderRecentHistory();
      });

      row.appendChild(delBtn);

      const applyRecord = () => {
        closeTrendPopoverImmediate();
        currency = item.from;
        if (targetCurrency !== item.to) {
          targetCurrency = item.to;
          persistTargetCurrency();
        }
        amount = item.amount;
        amountInputText = FXS.normalizeAmount(item.amount) || String(item.amount);
        $('amountInput').value = amountInputText;
        persistLastSelection('popup', true);
        commitRecentRecord(amount, currency, targetCurrency);
        renderAll();
      };

      row.addEventListener('click', applyRecord);
      row.addEventListener('keydown', (e) => {
        if (e.target !== row) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          applyRecord();
        }
      });

      listEl.appendChild(row);
    };

    for (let i = 0; i < pinnedItems.length; i++) {
      appendRow(pinnedItems[i]);
    }

    if (pinnedItems.length > 0 && unpinnedItems.length > 0) {
      const divider = document.createElement('div');
      divider.className = 'fx-recent-divider';
      divider.setAttribute('role', 'separator');
      listEl.appendChild(divider);
    }

    for (let i = 0; i < unpinnedItems.length; i++) {
      appendRow(unpinnedItems[i]);
    }
  }

  function togglePinRecentItem(item) {
    clearUndoState();
    if (item.pinned) {
      if (trendState.open && trendState.itemKey === item.key) {
        closeTrendPopoverImmediate();
      }
      const res = FXS.unpinRecentHistory(recentHistory, item.key, Date.now());
      recentHistory = res.list;
      FXS.safeSetRecentHistory(recentHistory);
      renderRecentHistory();
      return;
    }

    const now = Date.now();
    const pinnedRate = FXC.getExchangeRate(rates, item.from, item.to);
    const pinnedDay = FXS.getLocalDayKey(now);
    const res = FXS.pinRecentHistory(recentHistory, item.key, {
      pinnedAt: now,
      pinnedRate,
      pinnedConverted: item.amount * pinnedRate,
      pinnedDay,
      pinnedRateSource: rateSource
    });

    if (!res.ok) {
      showToast(res.message || '最多固定 6 条记录，请先取消一条已固定记录', 'warn', 2400);
      return;
    }

    recentHistory = res.list;
    FXS.safeSetRecentHistory(recentHistory);
    // 同步沉淀当日基点到 fx-pin-snapshots
    recordSinglePinSnapshot(item.from, item.to, pinnedRate, pinnedDay);
    renderRecentHistory();
  }

  // ---------- Hover 纯 SVG 趋势 Popover (#fxTrendPopover) ----------
  function cancelPendingTrendEnter() {
    if (trendState.enterTimer) {
      clearTimeout(trendState.enterTimer);
      trendState.enterTimer = null;
    }
  }

  function cancelPendingTrendLeave() {
    if (trendState.leaveTimer) {
      clearTimeout(trendState.leaveTimer);
      trendState.leaveTimer = null;
    }
  }

  function clearTrendSkeletonTimer() {
    if (trendState.skeletonTimer) {
      clearTimeout(trendState.skeletonTimer);
      trendState.skeletonTimer = null;
    }
  }

  function scheduleTrendPopoverOpen(item, anchorEl) {
    cancelPendingTrendLeave();
    cancelPendingTrendEnter();
    if (trendState.open && trendState.itemKey === item.key) {
      return;
    }
    trendState.enterTimer = setTimeout(() => {
      trendState.enterTimer = null;
      openTrendPopover(item, anchorEl, { immediate: true, pinnedByClick: false });
    }, 150);
  }

  function scheduleTrendPopoverClose() {
    cancelPendingTrendEnter();
    cancelPendingTrendLeave();
    trendState.leaveTimer = setTimeout(() => {
      trendState.leaveTimer = null;
      closeTrendPopoverImmediate();
    }, 180);
  }

  function closeTrendPopoverImmediate() {
    cancelPendingTrendEnter();
    cancelPendingTrendLeave();
    clearTrendSkeletonTimer();
    trendState.requestSeq++;
    trendState.open = false;
    trendState.itemKey = null;
    trendState.anchorEl = null;
    trendState.pinnedByClick = false;
    const pop = $('fxTrendPopover');
    if (pop) {
      pop.hidden = true;
      pop.textContent = '';
    }
  }

  function positionTrendPopover(anchorEl) {
    const pop = $('fxTrendPopover');
    if (!pop || !anchorEl) return;
    const r = anchorEl.getBoundingClientRect();
    const { vw, vh } = getPopupViewportSize();
    const pw = pop.offsetWidth || Math.max(264, Math.min(320, vw - 164));
    const ph = pop.offsetHeight || 152;

    const left = Math.max(8, Math.min(Math.round(r.right - pw + 8), vw - pw - 8));
    const arrowX = Math.max(16, Math.min(Math.round((r.left + r.width / 2) - left), pw - 16));

    const spaceAbove = r.top - 8;
    const spaceBelow = vh - r.bottom - 8;
    let placement = 'top';
    let top;
    if (spaceAbove >= ph + 6 || spaceAbove >= spaceBelow) {
      placement = 'top';
      top = Math.max(8, Math.round(r.top - 6 - ph));
    } else {
      placement = 'bottom';
      top = Math.min(Math.max(8, vh - ph - 8), Math.round(r.bottom + 6));
    }

    pop.dataset.placement = placement;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.style.setProperty('--fx-arrow-x', `${arrowX}px`);
  }

  function buildTrendHeaderEl(item, windowLabel, delta) {
    const head = document.createElement('div');
    head.className = 'fx-trend-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'fx-trend-title-wrap';

    const pairEl = document.createElement('span');
    pairEl.className = 'fx-trend-pair';
    pairEl.textContent = `${item.from} → ${item.to}`;
    titleWrap.appendChild(pairEl);

    if (windowLabel) {
      const winEl = document.createElement('span');
      winEl.className = 'fx-trend-win';
      winEl.textContent = windowLabel;
      titleWrap.appendChild(winEl);
    }

    const deltaPill = document.createElement('span');
    deltaPill.className = `fx-trend-delta-pill is-${delta.dir}`;
    deltaPill.appendChild(createDirectionSvg(delta.dir));
    const pctText = document.createElement('span');
    pctText.textContent = delta.preciseText;
    deltaPill.appendChild(pctText);

    head.appendChild(titleWrap);
    head.appendChild(deltaPill);
    return head;
  }

  function buildTrendFooterEl(item, delta, sourceLabel) {
    const frag = document.createDocumentFragment();
    const toCur = FXC.findCurrency(item.to);
    const liveConverted = FXC.convertAmount(rates, item.amount, item.from, item.to);
    const pinnedConverted = Number.isFinite(item.pinnedConverted)
      ? item.pinnedConverted
      : item.amount * delta.baseRate;

    const foot = document.createElement('div');
    foot.className = 'fx-trend-foot';

    const leftCol = document.createElement('div');
    leftCol.className = 'fx-trend-col';
    const leftLbl = document.createElement('span');
    leftLbl.className = 'fx-trend-stat-lbl';
    leftLbl.textContent = `Pin 时 ${FXS.formatMonthDayTime(item.pinnedAt)}`;
    const leftVal = document.createElement('span');
    leftVal.className = 'fx-trend-stat-val';
    leftVal.textContent = `1=${FXC.fmtRate(delta.baseRate)} · ${toCur.symbol}${FXC.fmtAmount(pinnedConverted, toCur.decimals)}`;
    leftCol.appendChild(leftLbl);
    leftCol.appendChild(leftVal);

    const rightCol = document.createElement('div');
    rightCol.className = 'fx-trend-col is-right';
    const rightLbl = document.createElement('span');
    rightLbl.className = 'fx-trend-stat-lbl';
    rightLbl.textContent = '当前实时';
    const rightVal = document.createElement('span');
    rightVal.className = 'fx-trend-stat-val';
    rightVal.textContent = `1=${FXC.fmtRate(delta.liveRate)} · ${toCur.symbol}${FXC.fmtAmount(liveConverted, toCur.decimals)}`;
    rightCol.appendChild(rightLbl);
    rightCol.appendChild(rightVal);

    foot.appendChild(leftCol);
    foot.appendChild(rightCol);
    frag.appendChild(foot);

    const meta = document.createElement('div');
    meta.className = 'fx-trend-meta-line';
    const note = document.createElement('span');
    note.textContent = delta.tooltipText;
    note.style.overflow = 'hidden';
    note.style.textOverflow = 'ellipsis';
    note.style.whiteSpace = 'nowrap';
    meta.appendChild(note);

    if (sourceLabel) {
      const srcTag = document.createElement('span');
      srcTag.className = 'fx-trend-src-tag';
      srcTag.textContent = sourceLabel;
      meta.appendChild(srcTag);
    }

    frag.appendChild(meta);
    return frag;
  }

  /**
   * 7 层纯原生 SVG 走势图（244×76，内绘盒 x∈[6,238], y∈[14,62]）
   */
  function buildTrendSparklineSvg(points, item, delta, gradId) {
    const W = 244;
    const H = 76;
    const xMin = 6;
    const xMax = 238;
    const yTop = 14;
    const yBot = 62;

    const strokeVar = delta.dir === 'up'
      ? 'var(--fx-trend-up-stroke)'
      : (delta.dir === 'down' ? 'var(--fx-trend-down-stroke)' : 'var(--fx-trend-flat-stroke)');

    const svg = createSvgEl('svg', {
      class: 'fx-trend-svg',
      width: String(W),
      height: String(H),
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': `${item.from} 兑 ${item.to} 汇率走势折线图`
    });

    // 计算极值并防除零（纳入 pinnedRate 基准）
    let dataMin = Infinity;
    let dataMax = -Infinity;
    let maxIdx = 0;
    let minIdx = 0;
    for (let i = 0; i < points.length; i++) {
      const r = points[i].rate;
      if (r > dataMax) {
        dataMax = r;
        maxIdx = i;
      }
      if (r < dataMin) {
        dataMin = r;
        minIdx = i;
      }
    }

    let domainMin = Math.min(dataMin, delta.baseRate);
    let domainMax = Math.max(dataMax, delta.baseRate);
    if (Math.abs(domainMax - domainMin) < 1e-12) {
      const pad = Math.max(Math.abs(domainMax) * 0.005, 0.0001);
      domainMin -= pad;
      domainMax += pad;
    }

    const mapX = (i) => {
      if (points.length <= 1) return (xMin + xMax) / 2;
      return xMin + (i / (points.length - 1)) * (xMax - xMin);
    };
    const mapY = (val) => {
      const ratio = (val - domainMin) / (domainMax - domainMin);
      return yBot - ratio * (yBot - yTop);
    };

    const coords = points.map((p, i) => ({
      x: Number(mapX(i).toFixed(2)),
      y: Number(mapY(p.rate).toFixed(2)),
      day: p.day,
      rate: p.rate
    }));

    const baseY = Number(Math.max(yTop, Math.min(yBot, mapY(delta.baseRate))).toFixed(2));

    // Layer 1: <defs><linearGradient>
    const defs = createSvgEl('defs');
    const grad = createSvgEl('linearGradient', {
      id: gradId,
      x1: '0',
      y1: '0',
      x2: '0',
      y2: '1'
    });
    grad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': strokeVar, 'stop-opacity': '0.20' }));
    grad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': strokeVar, 'stop-opacity': '0' }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    // Layer 2: Pin 基准水平虚线 + 防碰撞 Pin 标注
    svg.appendChild(createSvgEl('line', {
      x1: String(xMin),
      x2: String(xMax),
      y1: String(baseY),
      y2: String(baseY),
      stroke: 'var(--fx-trend-baseline)',
      'stroke-width': '1',
      'stroke-dasharray': '3 2.5'
    }));

    const pinLabelY = baseY > yTop + 11 ? baseY - 3 : baseY + 9;
    const pinText = createSvgEl('text', {
      x: String(xMin),
      y: String(pinLabelY.toFixed(1)),
      fill: 'var(--fx-trend-baseline-dot)',
      'font-size': '8.5',
      'font-weight': '700',
      'text-anchor': 'start'
    });
    pinText.textContent = 'Pin';
    svg.appendChild(pinText);

    // Layer 3: 柔光面积填充 <path>
    let lineD = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 1; i < coords.length; i++) {
      lineD += ` L ${coords[i].x} ${coords[i].y}`;
    }
    const lastPt = coords[coords.length - 1];
    const areaD = `${lineD} L ${lastPt.x} ${yBot} L ${coords[0].x} ${yBot} Z`;
    svg.appendChild(createSvgEl('path', {
      d: areaD,
      fill: `url(#${gradId})`
    }));

    // Layer 4: 主走势折线 <path>
    svg.appendChild(createSvgEl('path', {
      d: lineD,
      fill: 'none',
      stroke: strokeVar,
      'stroke-width': '1.75',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    }));

    // Layer 5: Pin 基准点空心圆标（当 pinnedDay 落在窗口区间内）
    const firstDay = points[0].day;
    const lastDay = points[points.length - 1].day;
    if (item.pinnedDay && item.pinnedDay >= firstDay && item.pinnedDay <= lastDay) {
      let pinPointIdx = -1;
      for (let i = 0; i < points.length; i++) {
        if (points[i].day === item.pinnedDay) {
          pinPointIdx = i;
          break;
        }
        if (points[i].day > item.pinnedDay) {
          pinPointIdx = Math.max(0, i - 1);
          break;
        }
      }
      if (pinPointIdx >= 0) {
        svg.appendChild(createSvgEl('circle', {
          cx: String(coords[pinPointIdx].x),
          cy: String(baseY),
          r: '3',
          fill: 'var(--fx-bg-elevated)',
          stroke: 'var(--fx-trend-baseline-dot)',
          'stroke-width': '1.5'
        }));
      }
    }

    // Layer 6: 当前实时点高亮圆标（外光晕 r=5.5 + 实心核 r=2.75）
    svg.appendChild(createSvgEl('circle', {
      cx: String(lastPt.x),
      cy: String(lastPt.y),
      r: '5.5',
      fill: strokeVar,
      opacity: '0.22'
    }));
    svg.appendChild(createSvgEl('circle', {
      cx: String(lastPt.x),
      cy: String(lastPt.y),
      r: '2.75',
      fill: strokeVar
    }));

    // Layer 7: 极值标注（顶 y=9 / 底 y=73，x 夹紧按象限切 text-anchor 防裁切）
    const anchorForX = (x) => (x < 56 ? 'start' : (x > 188 ? 'end' : 'middle'));
    const maxX = Math.max(xMin, Math.min(xMax, coords[maxIdx].x));
    const minX = Math.max(xMin, Math.min(xMax, coords[minIdx].x));

    const highLabel = createSvgEl('text', {
      x: String(maxX.toFixed(1)),
      y: '9',
      fill: 'var(--fx-text-muted)',
      'font-size': '8.5',
      'font-weight': '600',
      'text-anchor': anchorForX(maxX)
    });
    highLabel.textContent = `高 ${FXC.fmtRate(dataMax)}`;
    svg.appendChild(highLabel);

    const lowLabel = createSvgEl('text', {
      x: String(minX.toFixed(1)),
      y: '73',
      fill: 'var(--fx-text-muted)',
      'font-size': '8.5',
      'font-weight': '600',
      'text-anchor': anchorForX(minX)
    });
    lowLabel.textContent = `低 ${FXC.fmtRate(dataMin)}`;
    svg.appendChild(lowLabel);

    return svg;
  }

  function buildDegradedBridgeSvg(delta) {
    const strokeVar = delta.dir === 'up'
      ? 'var(--fx-trend-up-stroke)'
      : (delta.dir === 'down' ? 'var(--fx-trend-down-stroke)' : 'var(--fx-trend-flat-stroke)');

    const svg = createSvgEl('svg', {
      width: '204',
      height: '18',
      viewBox: '0 0 204 18',
      'aria-hidden': 'true'
    });
    const pinLbl = createSvgEl('text', {
      x: '2',
      y: '12',
      fill: 'var(--fx-text-muted)',
      'font-size': '9.5',
      'font-weight': '700'
    });
    pinLbl.textContent = 'Pin';
    svg.appendChild(pinLbl);

    svg.appendChild(createSvgEl('circle', {
      cx: '28',
      cy: '9',
      r: '3',
      fill: 'var(--fx-bg-elevated)',
      stroke: 'var(--fx-trend-baseline-dot)',
      'stroke-width': '1.5'
    }));
    svg.appendChild(createSvgEl('line', {
      x1: '35',
      y1: '9',
      x2: '154',
      y2: '9',
      stroke: 'var(--fx-trend-baseline)',
      'stroke-width': '1.2',
      'stroke-dasharray': '3 3'
    }));
    svg.appendChild(createSvgEl('path', {
      d: 'M151 6L156 9L151 12',
      fill: 'none',
      stroke: strokeVar,
      'stroke-width': '1.4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    }));
    svg.appendChild(createSvgEl('circle', {
      cx: '164',
      cy: '9',
      r: '3.2',
      fill: strokeVar
    }));

    const curLbl = createSvgEl('text', {
      x: '172',
      y: '12',
      fill: 'var(--fx-brand)',
      'font-size': '9.5',
      'font-weight': '700'
    });
    curLbl.textContent = '当前';
    svg.appendChild(curLbl);

    return svg;
  }

  function sliceAndAlignHistoryPoints(rawPoints, item, currentRate, todayKey) {
    const elapsedDays = item.pinnedDay ? Math.max(0, FXS.diffLocalDays(item.pinnedDay, todayKey)) : 0;
    let windowLabel = '近 14 天';
    let footnote = '';
    let startCutoff = FXS.shiftLocalDayKey(todayKey, -13);

    if (elapsedDays >= 14 && elapsedDays <= 30) {
      windowLabel = '自固定日';
      startCutoff = item.pinnedDay;
    } else if (elapsedDays > 30) {
      windowLabel = '近 30 天';
      startCutoff = FXS.shiftLocalDayKey(todayKey, -29);
      footnote = '固定日早于近 30 天，虚线为固定基准价';
    }

    const filtered = [];
    if (Array.isArray(rawPoints)) {
      for (let i = 0; i < rawPoints.length; i++) {
        const p = rawPoints[i];
        if (p && p.day >= startCutoff && Number.isFinite(p.rate) && p.rate > 0) {
          filtered.push({ day: p.day, rate: p.rate });
        }
      }
    }

    // 末端实时点对齐（不伪造中间插值，但确保曲线终点与列表实时价 100% 一致）
    if (filtered.length > 0 && Number.isFinite(currentRate) && currentRate > 0) {
      const last = filtered[filtered.length - 1];
      if (last.day < todayKey) {
        filtered.push({ day: todayKey, rate: currentRate, isLive: true });
      } else if (last.day === todayKey) {
        filtered[filtered.length - 1] = { day: todayKey, rate: currentRate, isLive: true };
      }
    }

    return { points: filtered, windowLabel, footnote };
  }

  function renderTrendPopoverState(mode, item, anchorEl, payload) {
    const pop = $('fxTrendPopover');
    if (!pop) return;
    const delta = computePinDelta(item);
    pop.textContent = '';

    if (mode === 'loading') {
      pop.dataset.state = 'loading';
      pop.appendChild(buildTrendHeaderEl(item, '加载中', delta));
      const skel = document.createElement('div');
      skel.className = 'fx-trend-skeleton';
      pop.appendChild(skel);
      pop.appendChild(buildTrendFooterEl(item, delta, '获取走势'));
    } else if (mode === 'chart') {
      pop.dataset.state = 'chart';
      pop.appendChild(buildTrendHeaderEl(item, payload.windowLabel, delta));
      const wrap = document.createElement('div');
      wrap.className = 'fx-trend-svg-wrap';
      wrap.appendChild(buildTrendSparklineSvg(payload.points, item, delta, `fxTrendGrad-${trendState.requestSeq}`));
      pop.appendChild(wrap);
      if (payload.footnote) {
        const fn = document.createElement('div');
        fn.className = 'fx-trend-footnote';
        fn.textContent = payload.footnote;
        pop.appendChild(fn);
      }
      pop.appendChild(buildTrendFooterEl(item, delta, payload.sourceLabel));
    } else if (mode === 'degraded') {
      pop.dataset.state = 'degraded';
      pop.appendChild(buildTrendHeaderEl(item, payload.windowLabel, delta));
      const box = document.createElement('div');
      box.className = 'fx-trend-degraded';
      box.appendChild(buildDegradedBridgeSvg(delta));
      const msg = document.createElement('div');
      msg.className = 'fx-trend-degraded-msg';
      msg.textContent = payload.message;
      box.appendChild(msg);
      pop.appendChild(box);
      pop.appendChild(buildTrendFooterEl(item, delta, payload.sourceLabel));
    } else if (mode === 'error') {
      pop.dataset.state = 'error';
      pop.appendChild(buildTrendHeaderEl(item, '暂无曲线', delta));
      const box = document.createElement('div');
      box.className = 'fx-trend-error';
      const txt = document.createElement('span');
      txt.className = 'fx-trend-error-text';
      txt.textContent = '历史走势加载失败';
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'fx-trend-retry-btn';
      retryBtn.textContent = '重试';
      retryBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTrendPopover(item, anchorEl, { immediate: true, force: true, pinnedByClick: trendState.pinnedByClick });
      });
      box.appendChild(txt);
      box.appendChild(retryBtn);
      pop.appendChild(box);
      pop.appendChild(buildTrendFooterEl(item, delta, '离线兜底'));
    }

    pop.hidden = false;
    positionTrendPopover(anchorEl);
  }

  async function openTrendPopover(item, anchorEl, opts) {
    closeRowsPopover();
    cancelPendingTrendLeave();
    clearTrendSkeletonTimer();

    const seq = ++trendState.requestSeq;
    trendState.open = true;
    trendState.itemKey = item.key;
    trendState.anchorEl = anchorEl;
    trendState.pinnedByClick = Boolean(opts && opts.pinnedByClick);

    // 超过 80ms 未返回才展示骨架态（命中缓存瞬返不闪骨架）
    trendState.skeletonTimer = setTimeout(() => {
      if (trendState.open && trendState.requestSeq === seq) {
        renderTrendPopoverState('loading', item, anchorEl, {});
      }
    }, 80);

    const res = await sendBgMessage({
      type: 'FX_GET_HISTORY',
      from: item.from,
      to: item.to,
      force: Boolean(opts && opts.force)
    });

    clearTrendSkeletonTimer();

    // 竞态防护：序号不匹配或 Popover 已关闭直接丢弃旧包
    if (!trendState.open || trendState.requestSeq !== seq) {
      return;
    }

    const todayKey = FXS.getLocalDayKey(Date.now());
    const liveRate = FXC.getExchangeRate(rates, item.from, item.to);
    const supported = FXC.isFrankfurterSupported(item.from, item.to);

    if (!res || !res.ok || res.source === 'error') {
      renderTrendPopoverState('error', item, anchorEl, {});
      return;
    }

    const rawPoints = Array.isArray(res.points) ? res.points : [];
    const sliced = sliceAndAlignHistoryPoints(rawPoints, item, liveRate, todayKey);

    let sourceLabel = 'ECB 欧洲央行';
    if (res.source === 'frankfurter-stale-cache') {
      sourceLabel = '离线缓存';
    } else if (res.source === 'local-snapshots') {
      sourceLabel = `本地每日快照(${rawPoints.length}天)`;
    }

    if (sliced.points.length >= 2) {
      renderTrendPopoverState('chart', item, anchorEl, {
        points: sliced.points,
        windowLabel: res.source === 'local-snapshots' ? `快照 ${sliced.points.length} 天` : sliced.windowLabel,
        footnote: sliced.footnote,
        sourceLabel
      });
    } else {
      const msg = !supported
        ? '该币种暂不支持央行历史接口，已开启本地每日快照，累计 2 天起自动绘制曲线'
        : '走势累计中，次日刷新后自动绘制曲线';
      renderTrendPopoverState('degraded', item, anchorEl, {
        windowLabel: !supported ? '本地快照' : '累计中',
        message: msg,
        sourceLabel
      });
    }
  }

  // ---------- 渲染底部停靠式常用价区 ----------
  function renderCommonAmounts(flashVal) {
    const grid = $('amountChips');
    const resetBtn = $('resetAmountsBtn');
    const defaultSet = new Set(FXC.DEFAULT_COMMON_AMOUNTS);
    const isDefault = FXS.isCustomAmountsDefault(customAmounts);

    if (resetBtn) resetBtn.hidden = isDefault;
    grid.textContent = '';

    const hasInput = amountInputText.trim() !== '' && Number.isFinite(amount);

    for (let i = 0; i < customAmounts.length; i++) {
      const n = customAmounts[i];
      const isDefaultChip = defaultSet.has(n);
      const isActive = hasInput && Math.abs(amount - n) < 1e-9;

      const chip = document.createElement('div');
      chip.className = 'fx-amount-chip' + (isDefaultChip ? '' : ' is-custom') + (isActive ? ' active' : '');
      chip.dataset.amount = String(n);
      chip.tabIndex = 0;
      chip.setAttribute('role', 'button');
      chip.title = `点击填入 ${n}`;

      if (flashVal !== undefined && Math.abs(n - flashVal) < 1e-9) {
        chip.classList.add('is-flash');
        setTimeout(() => chip.classList.remove('is-flash'), 1200);
      }

      const valSpan = document.createElement('span');
      valSpan.className = 'fx-chip-val';
      valSpan.textContent = String(n);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'fx-chip-del';
      delBtn.textContent = '×';
      delBtn.title = `删除常用价 ${n}`;
      delBtn.setAttribute('aria-label', `删除常用价 ${n}`);
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        customAmounts = FXS.removeCustomAmount(customAmounts, n);
        FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.CUSTOM_AMOUNTS]: customAmounts });
        renderCommonAmounts();
      });

      const applyAmount = () => {
        amount = n;
        amountInputText = String(n);
        $('amountInput').value = amountInputText;
        persistLastSelection('popup', true);
        if (currency !== targetCurrency) {
          commitRecentRecord(amount, currency, targetCurrency);
        }
        renderFocusCards();
        renderCommonAmounts();
      };

      chip.addEventListener('click', applyAmount);
      chip.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          applyAmount();
        }
      });

      chip.appendChild(valSpan);
      chip.appendChild(delBtn);
      grid.appendChild(chip);
    }

    if (isAddingAmount) {
      const editor = document.createElement('div');
      editor.className = 'fx-amount-inline-editor';

      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.className = 'fx-amount-inline-input';
      input.placeholder = '如 19.9';
      input.setAttribute('aria-label', '输入新常用价');

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'fx-inline-act fx-inline-ok';
      okBtn.textContent = '✓';
      okBtn.title = '确认添加';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'fx-inline-act fx-inline-cancel';
      cancelBtn.textContent = '✕';
      cancelBtn.title = '取消';

      const submitNewAmount = () => {
        const res = FXS.validateAndAddCustomAmount(customAmounts, input.value);
        if (!res.ok) {
          editor.classList.add('is-error');
          showToast(res.message || '请输入有效正数', 'error', 1800);
          setTimeout(() => editor.classList.remove('is-error'), 1200);
          if (res.reason === 'duplicate' && res.existingValue !== undefined) {
            isAddingAmount = false;
            renderCommonAmounts(res.existingValue);
          } else {
            input.focus();
          }
          return;
        }
        customAmounts = res.list;
        isAddingAmount = false;
        FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.CUSTOM_AMOUNTS]: customAmounts });
        renderCommonAmounts(res.value);
      };

      okBtn.addEventListener('click', submitNewAmount);
      cancelBtn.addEventListener('click', () => {
        isAddingAmount = false;
        renderCommonAmounts();
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitNewAmount();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          isAddingAmount = false;
          renderCommonAmounts();
        }
      });

      editor.appendChild(input);
      editor.appendChild(okBtn);
      editor.appendChild(cancelBtn);
      grid.appendChild(editor);

      setTimeout(() => input.focus(), 0);
    } else {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'fx-amount-add-btn';
      addBtn.textContent = '+';
      const atLimit = customAmounts.length >= FXS.MAX_CUSTOM_AMOUNTS;
      addBtn.disabled = atLimit;
      addBtn.title = atLimit ? `最多添加 ${FXS.MAX_CUSTOM_AMOUNTS} 个常用价` : '添加自定义常用价';
      addBtn.setAttribute('aria-label', '添加自定义常用价');
      addBtn.addEventListener('click', () => {
        if (customAmounts.length >= FXS.MAX_CUSTOM_AMOUNTS) return;
        isAddingAmount = true;
        renderCommonAmounts();
      });
      grid.appendChild(addBtn);
    }

    // R=6 隐藏标题行时保留恢复默认入口可达性
    if (quickRows === 6 && !isDefault) {
      const inlineReset = document.createElement('button');
      inlineReset.type = 'button';
      inlineReset.id = 'resetAmountsInlineBtn';
      inlineReset.className = 'fx-amount-reset-inline';
      inlineReset.textContent = '↺ 默认';
      inlineReset.title = '恢复默认常用价';
      inlineReset.addEventListener('click', resetCommonAmountsToDefault);
      grid.appendChild(inlineReset);
    }
  }

  function resetCommonAmountsToDefault() {
    customAmounts = FXC.DEFAULT_COMMON_AMOUNTS.slice();
    isAddingAmount = false;
    FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.CUSTOM_AMOUNTS]: customAmounts });
    renderCommonAmounts();
  }

  // ---------- 渲染汇率一览 Tab ----------
  function renderRatesList() {
    const listEl = $('ratesList');
    const clearBtn = $('ratesSearchClear');
    const kw = ratesSearchKeyword.trim().toLowerCase();
    if (clearBtn) clearBtn.hidden = kw.length === 0;
    listEl.textContent = '';

    const tgtCur = FXC.findCurrency(targetCurrency);

    const orderedCodes = popularOrder.filter((code) => code !== targetCurrency);
    const filtered = [];
    for (let i = 0; i < orderedCodes.length; i++) {
      const c = FXC.findCurrency(orderedCodes[i]);
      if (!kw) {
        filtered.push(c);
        continue;
      }
      if (
        c.code.toLowerCase().includes(kw) ||
        c.name.toLowerCase().includes(kw) ||
        c.symbol.toLowerCase().includes(kw) ||
        (Array.isArray(c.zh) && c.zh.some((z) => z.toLowerCase().includes(kw)))
      ) {
        filtered.push(c);
      }
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fx-rates-empty';
      empty.textContent = '无匹配币种';
      listEl.appendChild(empty);
      return;
    }

    for (let i = 0; i < filtered.length; i++) {
      const c = filtered[i];
      const oneRate = FXC.getExchangeRate(rates, c.code, targetCurrency);
      const hundredRate = oneRate * 100;

      const row = document.createElement('div');
      row.className = 'fx-rates-row' + (c.code === currency ? ' is-active' : '');
      row.setAttribute('role', 'listitem');
      row.tabIndex = 0;
      row.title = `点击切换源币种为 ${c.symbol} ${c.code} ${c.name}`;

      const sym = document.createElement('span');
      sym.className = 'fx-rates-sym';
      applySymBadge(sym, c.symbol);

      const flag = FXC.createFlagEl(document, c.code);

      const codeEl = document.createElement('span');
      codeEl.className = 'fx-rates-code';
      codeEl.textContent = c.code;

      const nameEl = document.createElement('span');
      nameEl.className = 'fx-rates-name';
      nameEl.textContent = c.name;

      const col1 = document.createElement('span');
      col1.className = 'fx-rates-num';
      col1.textContent = FXC.fmtRate(oneRate);

      const col100 = document.createElement('span');
      col100.className = 'fx-rates-num is-primary';
      col100.textContent = FXC.fmtAmount(hundredRate, tgtCur.decimals);

      const pickRow = () => {
        selectSourceCurrency(c.code, true);
        switchTab('convert', false);
      };

      row.addEventListener('click', pickRow);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickRow();
        }
      });

      row.appendChild(sym);
      row.appendChild(flag);
      row.appendChild(codeEl);
      row.appendChild(nameEl);
      row.appendChild(col1);
      row.appendChild(col100);
      listEl.appendChild(row);
    }
  }

  function renderFooter() {
    const timeEl = $('cacheTimeLine');
    const srcEl = $('footerSource');

    if (rateSource === 'fallback' || !rateFetchedAt) {
      timeEl.className = 'fx-cache-time is-offline';
      timeEl.textContent = `离线备用汇率 · ${rateDate}`;
    } else {
      timeEl.className = 'fx-cache-time';
      timeEl.textContent = `汇率更新于 ${FXS.formatLocalDateTime(rateFetchedAt, false)}（每日自动更新）`;
    }

    if (rateProvider === 'frankfurter' && staleCodes.length > 0) {
      srcEl.title = `当前使用备源 Frankfurter（参考日 ${rateDate}），以下币种沿用最近有效缓存：${staleCodes.join(', ')}`;
    } else {
      srcEl.title = `数据来源：open.er-api 全球多源与 Frankfurter（参考日 ${rateDate}）`;
    }
  }

  function renderAll(opts) {
    renderFocusCards();
    renderRecentHistory(opts);
    renderCommonAmounts();
    renderRatesList();
    renderFooter();
  }

  // ---------- Autosuggestion 5 列货币选择弹层 (#fxCurrencyPicker) ----------
  function setTriggerExpanded(activeTrigger, expanded) {
    const triggers = [$('targetCurBtn'), $('ratesTargetBtn'), $('sourceTrigger'), $('quickMoreBtn')];
    for (let i = 0; i < triggers.length; i++) {
      const t = triggers[i];
      if (!t) continue;
      t.setAttribute('aria-expanded', expanded && t === activeTrigger ? 'true' : 'false');
    }
  }

  function setPickerActiveIndex(idx, shouldScroll) {
    const searchEl = $('fxPickerSearch');
    if (pickerState.activeIndex >= 0 && pickerState.optionEls[pickerState.activeIndex]) {
      pickerState.optionEls[pickerState.activeIndex].classList.remove('is-focused');
    }

    if (idx < 0 || idx >= pickerState.optionEls.length) {
      pickerState.activeIndex = -1;
      if (searchEl) searchEl.removeAttribute('aria-activedescendant');
      return;
    }

    pickerState.activeIndex = idx;
    const targetEl = pickerState.optionEls[idx];
    targetEl.classList.add('is-focused');
    if (searchEl) searchEl.setAttribute('aria-activedescendant', targetEl.id);
    if (shouldScroll && typeof targetEl.scrollIntoView === 'function') {
      targetEl.scrollIntoView({ block: 'nearest' });
    }
  }

  function commitPickerSelection(code) {
    if (!FXC.isValidCurrency(code)) return;
    const mode = pickerState.mode;
    const currentCode = mode === 'target' ? targetCurrency : currency;
    closeCurrencyPicker({ restoreFocus: true });

    // 幂等重选：静默关闭归还焦点无副作用
    if (code === currentCode) return;

    if (mode === 'target') {
      selectTargetCurrency(code);
    } else {
      selectSourceCurrency(code, true);
    }
  }

  function createPickerOptionEl(cur, index, isSelected, highlightQuery) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fx-picker-option' + (isSelected ? ' is-selected' : '');
    btn.setAttribute('role', 'option');
    btn.id = `fxPickerOpt-${cur.code}`;
    btn.dataset.code = cur.code;
    btn.dataset.index = String(index);
    btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    btn.tabIndex = -1;

    const symEl = document.createElement('span');
    symEl.className = 'fx-picker-sym';
    symEl.dataset.symLen = FXC.symLenTier(cur.symbol);
    appendHighlightedText(symEl, cur.symbol, highlightQuery);

    const flagEl = FXC.createFlagEl(document, cur.code);

    const codeEl = document.createElement('span');
    codeEl.className = 'fx-picker-code';
    appendHighlightedText(codeEl, cur.code, highlightQuery);

    const nameEl = document.createElement('span');
    nameEl.className = 'fx-picker-name';
    appendHighlightedText(nameEl, cur.name, highlightQuery);

    const checkEl = document.createElement('span');
    checkEl.className = 'fx-picker-check';
    checkEl.setAttribute('aria-hidden', 'true');
    checkEl.appendChild(createCheckSvg());

    btn.appendChild(symEl);
    btn.appendChild(flagEl);
    btn.appendChild(codeEl);
    btn.appendChild(nameEl);
    btn.appendChild(checkEl);

    btn.addEventListener('click', () => {
      commitPickerSelection(cur.code);
    });

    btn.addEventListener('pointermove', (e) => {
      if (pickerState.lastPointerX === e.clientX && pickerState.lastPointerY === e.clientY) {
        return;
      }
      pickerState.lastPointerX = e.clientX;
      pickerState.lastPointerY = e.clientY;
      setPickerActiveIndex(index, false);
    });

    return btn;
  }

  function renderPickerList(opts) {
    const listEl = $('fxPickerList');
    const clearBtn = $('fxPickerSearchClear');
    const searchEl = $('fxPickerSearch');
    if (!listEl) return;

    const selectedCode = pickerState.mode === 'target' ? targetCurrency : currency;
    const rawTrimmed = pickerState.query.trim();
    if (clearBtn) clearBtn.hidden = pickerState.query.length === 0;

    listEl.textContent = '';
    pickerState.visibleCodes = [];
    pickerState.optionEls = [];
    pickerState.activeIndex = -1;

    const groupOpts = { popularOrder, quickRows };

    if (!rawTrimmed) {
      const groups = FXC.getGroupedCurrencies(pickerState.mode, groupOpts);
      let selectedIdx = -1;

      for (let g = 0; g < groups.length; g++) {
        const grp = groups[g];
        const grpLabel = document.createElement('div');
        grpLabel.className = 'fx-picker-group-label';
        grpLabel.setAttribute('role', 'presentation');
        grpLabel.textContent = grp.label;
        listEl.appendChild(grpLabel);

        for (let i = 0; i < grp.items.length; i++) {
          const cur = grp.items[i];
          const idx = pickerState.visibleCodes.length;
          const isSelected = cur.code === selectedCode;
          if (isSelected) selectedIdx = idx;

          const optEl = createPickerOptionEl(cur, idx, isSelected, '');
          pickerState.visibleCodes.push(cur.code);
          pickerState.optionEls.push(optEl);
          listEl.appendChild(optEl);
        }
      }

      const initialIdx = selectedIdx >= 0 ? selectedIdx : (pickerState.optionEls.length > 0 ? 0 : -1);
      setPickerActiveIndex(initialIdx, Boolean(opts && opts.scrollToSelected));
      return;
    }

    const filtered = FXC.filterCurrencies(pickerState.query, pickerState.mode, groupOpts);
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fx-picker-empty';

      const msg = document.createElement('span');
      msg.textContent = `未找到与「${rawTrimmed}」匹配的货币`;

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.id = 'pickerEmptyReset';
      resetBtn.className = 'fx-picker-empty-reset';
      resetBtn.textContent = '清空搜索';
      resetBtn.addEventListener('click', () => {
        pickerState.query = '';
        if (searchEl) searchEl.value = '';
        renderPickerList({ scrollToSelected: true });
        if (searchEl) searchEl.focus();
      });

      empty.appendChild(msg);
      empty.appendChild(resetBtn);
      listEl.appendChild(empty);

      if (searchEl) searchEl.removeAttribute('aria-activedescendant');
      return;
    }

    for (let i = 0; i < filtered.length; i++) {
      const cur = filtered[i];
      const isSelected = cur.code === selectedCode;
      const optEl = createPickerOptionEl(cur, i, isSelected, rawTrimmed);
      pickerState.visibleCodes.push(cur.code);
      pickerState.optionEls.push(optEl);
      listEl.appendChild(optEl);
    }

    // 搜索词非空时自动首项高亮 activeIndex = 0
    setPickerActiveIndex(0, true);
  }

  function positionCurrencyPicker(triggerEl) {
    const picker = $('fxCurrencyPicker');
    if (!picker) return;
    const { vh } = getPopupViewportSize();
    const rect = triggerEl ? triggerEl.getBoundingClientRect() : { top: 44, bottom: 76 };

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const maxCap = Math.max(312, vh - 116);

    if (spaceBelow >= 210 || spaceBelow >= spaceAbove) {
      const maxH = Math.min(maxCap, Math.max(164, Math.floor(spaceBelow)));
      picker.dataset.placement = 'bottom';
      picker.style.top = `${Math.max(8, Math.round(rect.bottom + 4))}px`;
      picker.style.bottom = '';
      picker.style.maxHeight = `${maxH}px`;
    } else {
      const maxH = Math.min(maxCap, Math.max(164, Math.floor(spaceAbove)));
      picker.dataset.placement = 'top';
      picker.style.top = '';
      picker.style.bottom = `${Math.max(8, Math.round(vh - rect.top + 4))}px`;
      picker.style.maxHeight = `${maxH}px`;
    }
  }

  function openCurrencyPicker(mode, triggerEl) {
    closeRowsPopover();
    closeTrendPopoverImmediate();
    if (sortState.open) closeSortSheet({ restoreFocus: false });

    const normalizedMode = mode === 'target' ? 'target' : 'source';
    if (pickerState.open && pickerState.triggerEl === triggerEl && pickerState.mode === normalizedMode) {
      closeCurrencyPicker({ restoreFocus: true });
      return;
    }

    const backdrop = $('fxPickerBackdrop');
    const picker = $('fxCurrencyPicker');
    const searchEl = $('fxPickerSearch');
    if (!backdrop || !picker || !searchEl) return;

    pickerState.open = true;
    pickerState.mode = normalizedMode;
    pickerState.triggerEl = triggerEl || null;
    pickerState.query = '';
    pickerState.isComposing = false;
    pickerState.lastPointerX = null;
    pickerState.lastPointerY = null;

    picker.dataset.mode = normalizedMode;
    picker.setAttribute('aria-label', normalizedMode === 'target' ? '选择目标货币' : '选择源货币');
    searchEl.placeholder = normalizedMode === 'target'
      ? '搜索目标币种（如 CNY、人民币、USD）'
      : '搜索源币种（如 HK$、港币、JPY）';
    searchEl.value = '';

    positionCurrencyPicker(triggerEl);
    backdrop.hidden = false;
    picker.hidden = false;
    setTriggerExpanded(triggerEl, true);

    renderPickerList({ scrollToSelected: true });
    searchEl.focus();
  }

  function closeCurrencyPicker(options) {
    if (!pickerState.open) return;
    const prevTrigger = pickerState.triggerEl;

    pickerState.open = false;
    pickerState.query = '';
    pickerState.activeIndex = -1;
    pickerState.visibleCodes = [];
    pickerState.optionEls = [];
    pickerState.triggerEl = null;
    pickerState.isComposing = false;
    pickerState.lastPointerX = null;
    pickerState.lastPointerY = null;

    const backdrop = $('fxPickerBackdrop');
    const picker = $('fxCurrencyPicker');
    const searchEl = $('fxPickerSearch');
    const clearBtn = $('fxPickerSearchClear');

    if (backdrop) backdrop.hidden = true;
    if (picker) picker.hidden = true;
    if (searchEl) {
      searchEl.value = '';
      searchEl.removeAttribute('aria-activedescendant');
    }
    if (clearBtn) clearBtn.hidden = true;
    setTriggerExpanded(null, false);

    if (options && options.restoreFocus && prevTrigger && typeof prevTrigger.focus === 'function') {
      prevTrigger.focus();
    }
  }

  function getPickerFocusableEls() {
    const ids = ['fxPickerSearch', 'fxPickerSearchClear', 'pickerEmptyReset', 'fxPickerClose'];
    const result = [];
    for (let i = 0; i < ids.length; i++) {
      const el = $(ids[i]);
      if (el && !el.hidden && !el.disabled) {
        result.push(el);
      }
    }
    return result;
  }

  function handlePickerKeydown(e) {
    if (!pickerState.open) return;

    if (e.key === 'Tab') {
      const focusables = getPickerFocusableEls();
      if (focusables.length === 0) return;
      e.preventDefault();
      const idx = focusables.indexOf(document.activeElement);
      const nextIdx = e.shiftKey
        ? (idx <= 0 ? focusables.length - 1 : idx - 1)
        : (idx < 0 || idx >= focusables.length - 1 ? 0 : idx + 1);
      focusables[nextIdx].focus();
      return;
    }

    const navKeys = ['Enter', 'Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!navKeys.includes(e.key)) return;

    // IME 组合态双重防护 + 50ms Enter 防误触保护窗
    if (e.isComposing || pickerState.isComposing || e.keyCode === 229) {
      return;
    }
    if (
      e.key === 'Enter' &&
      typeof performance !== 'undefined' &&
      performance.now() - pickerState.lastCompositionEndAt < 50
    ) {
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeCurrencyPicker({ restoreFocus: true });
      return;
    }

    const total = pickerState.optionEls.length;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (total > 0) {
        const next = pickerState.activeIndex < 0 ? 0 : (pickerState.activeIndex + 1) % total;
        setPickerActiveIndex(next, true);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (total > 0) {
        const prev = pickerState.activeIndex < 0 ? total - 1 : (pickerState.activeIndex - 1 + total) % total;
        setPickerActiveIndex(prev, true);
      }
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      if (total > 0) setPickerActiveIndex(0, true);
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      if (total > 0) setPickerActiveIndex(total - 1, true);
      return;
    }

    if (e.key === 'Enter') {
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.id === 'fxPickerClose' ||
          activeEl.id === 'fxPickerSearchClear' ||
          activeEl.id === 'pickerEmptyReset')
      ) {
        return;
      }
      e.preventDefault();
      if (pickerState.activeIndex >= 0 && pickerState.visibleCodes[pickerState.activeIndex]) {
        commitPickerSelection(pickerState.visibleCodes[pickerState.activeIndex]);
      }
    }
  }

  // ---------- 轻量自定义排序浮层 (.fx-sort-sheet) ----------
  function movePopularOrder(fromIdx, toIdx, focusCode) {
    if (fromIdx < 0 || fromIdx >= popularOrder.length) return;
    if (toIdx < 0 || toIdx >= popularOrder.length || fromIdx === toIdx) return;

    const next = popularOrder.slice();
    const moved = next.splice(fromIdx, 1)[0];
    next.splice(toIdx, 0, moved);
    popularOrder = FXC.sanitizePopularOrder(next);

    persistPopularOrder();
    buildQuickGrid();
    renderRatesList();
    renderSortSheet(focusCode || moved);
  }

  function pinPopularCurrencyToTop(code) {
    const idx = popularOrder.indexOf(code);
    if (idx === -1) return;
    if (idx > 0) {
      const next = popularOrder.slice();
      next.splice(idx, 1);
      next.unshift(code);
      popularOrder = FXC.sanitizePopularOrder(next);
      persistPopularOrder();
      buildQuickGrid();
      renderRatesList();
    }
    showToast(`已将 ${code} 置顶至第 1 位`, '', 1800);
    renderSortSheet();
  }

  function renderSortSheet(focusCodeAfterRender) {
    const listEl = $('fxSortList');
    const hintEl = $('fxSortHint');
    const resetBtn = $('fxSortResetBtn');
    const clearBtn = $('fxSortSearchClear');
    if (!listEl) return;

    const visibleCount = FXC.getVisibleQuickCount(quickRows);
    const kw = sortState.query.trim().toLowerCase();
    const isSearching = kw.length > 0;

    if (clearBtn) clearBtn.hidden = sortState.query.length === 0;
    if (hintEl) {
      hintEl.textContent = isSearching
        ? '搜索态：仅支持一键置顶（⤒）'
        : `前 ${visibleCount} 位直接展示（当前 ${quickRows} 行）`;
    }
    if (resetBtn) {
      resetBtn.hidden = FXC.isPopularOrderDefault(popularOrder);
    }

    listEl.textContent = '';

    const entries = [];
    for (let i = 0; i < popularOrder.length; i++) {
      const code = popularOrder[i];
      const c = FXC.findCurrency(code);
      if (!isSearching) {
        entries.push({ cur: c, fullIndex: i });
      } else if (
        c.code.toLowerCase().includes(kw) ||
        c.symbol.toLowerCase().includes(kw) ||
        c.name.toLowerCase().includes(kw) ||
        (Array.isArray(c.zh) && c.zh.some((z) => z.toLowerCase().includes(kw)))
      ) {
        entries.push({ cur: c, fullIndex: i });
      }
    }

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fx-picker-empty';
      empty.textContent = `未找到与「${sortState.query.trim()}」匹配的货币`;
      listEl.appendChild(empty);
      return;
    }

    let rowToFocus = null;

    for (let i = 0; i < entries.length; i++) {
      const { cur, fullIndex } = entries[i];

      const row = document.createElement('div');
      row.className = 'fx-sort-row' + (isSearching ? ' is-filter-mode' : '');
      row.dataset.code = cur.code;
      row.dataset.index = String(fullIndex);
      row.setAttribute('role', 'listitem');
      row.tabIndex = 0;
      row.draggable = !isSearching;

      const grip = document.createElement('span');
      grip.className = 'fx-sort-grip';
      grip.title = isSearching ? '清空搜索后可拖拽排序' : '拖拽调整顺序（支持 Alt+↑/↓）';
      grip.appendChild(createGripSvg());

      const rank = document.createElement('span');
      rank.className = 'fx-sort-rank';
      rank.textContent = String(fullIndex + 1);

      const sym = document.createElement('span');
      sym.className = 'fx-sort-sym';
      applySymBadge(sym, cur.symbol);

      const flag = FXC.createFlagEl(document, cur.code);

      const codeEl = document.createElement('span');
      codeEl.className = 'fx-sort-code';
      appendHighlightedText(codeEl, cur.code, isSearching ? sortState.query.trim() : '');

      const nameEl = document.createElement('span');
      nameEl.className = 'fx-sort-name';
      appendHighlightedText(nameEl, cur.name, isSearching ? sortState.query.trim() : '');

      const actions = document.createElement('div');
      actions.className = 'fx-sort-actions';

      const topBtn = document.createElement('button');
      topBtn.type = 'button';
      topBtn.className = 'fx-sort-act-btn';
      topBtn.textContent = '⤒';
      topBtn.title = `将 ${cur.code} 置顶至第 1 位`;
      topBtn.setAttribute('aria-label', `将 ${cur.code} 置顶至第 1 位`);
      topBtn.disabled = fullIndex === 0;
      topBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        pinPopularCurrencyToTop(cur.code);
      });

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'fx-sort-act-btn';
      upBtn.textContent = '↑';
      upBtn.title = isSearching ? '搜索态禁用上移，请用置顶' : `上移 ${cur.code}`;
      upBtn.setAttribute('aria-label', `上移 ${cur.code}`);
      upBtn.disabled = isSearching || fullIndex === 0;
      upBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        movePopularOrder(fullIndex, fullIndex - 1, cur.code);
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'fx-sort-act-btn';
      downBtn.textContent = '↓';
      downBtn.title = isSearching ? '搜索态禁用下移，请用置顶' : `下移 ${cur.code}`;
      downBtn.setAttribute('aria-label', `下移 ${cur.code}`);
      downBtn.disabled = isSearching || fullIndex === popularOrder.length - 1;
      downBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        movePopularOrder(fullIndex, fullIndex + 1, cur.code);
      });

      actions.appendChild(topBtn);
      actions.appendChild(upBtn);
      actions.appendChild(downBtn);

      row.appendChild(grip);
      row.appendChild(rank);
      row.appendChild(sym);
      row.appendChild(flag);
      row.appendChild(codeEl);
      row.appendChild(nameEl);
      row.appendChild(actions);

      // 键盘无障碍 Alt+↑ / Alt+↓
      row.addEventListener('keydown', (e) => {
        if (isSearching) return;
        if (e.altKey && e.key === 'ArrowUp' && fullIndex > 0) {
          e.preventDefault();
          movePopularOrder(fullIndex, fullIndex - 1, cur.code);
        } else if (e.altKey && e.key === 'ArrowDown' && fullIndex < popularOrder.length - 1) {
          e.preventDefault();
          movePopularOrder(fullIndex, fullIndex + 1, cur.code);
        }
      });

      // 原生零依赖 HTML5 Drag 排序（仅未过滤态启用）
      if (!isSearching) {
        row.addEventListener('dragstart', (e) => {
          sortState.dragCode = cur.code;
          row.classList.add('is-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', cur.code);
          }
        });

        row.addEventListener('dragend', () => {
          sortState.dragCode = null;
          row.classList.remove('is-dragging');
          const allRows = listEl.querySelectorAll('.fx-sort-row');
          for (let k = 0; k < allRows.length; k++) {
            allRows[k].classList.remove('is-drop-before', 'is-drop-after');
          }
        });

        row.addEventListener('dragover', (e) => {
          if (!sortState.dragCode || sortState.dragCode === cur.code) return;
          e.preventDefault();
          const rect = row.getBoundingClientRect();
          const after = e.clientY > rect.top + rect.height / 2;
          row.classList.toggle('is-drop-before', !after);
          row.classList.toggle('is-drop-after', after);
        });

        row.addEventListener('dragleave', () => {
          row.classList.remove('is-drop-before', 'is-drop-after');
        });

        row.addEventListener('drop', (e) => {
          e.preventDefault();
          const srcCode = sortState.dragCode || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
          row.classList.remove('is-drop-before', 'is-drop-after');
          if (!srcCode || srcCode === cur.code) return;
          const fromIdx = popularOrder.indexOf(srcCode);
          let targetIdx = popularOrder.indexOf(cur.code);
          if (fromIdx === -1 || targetIdx === -1) return;
          const rect = row.getBoundingClientRect();
          const after = e.clientY > rect.top + rect.height / 2;
          if (after) targetIdx += 1;
          if (fromIdx < targetIdx) targetIdx -= 1;
          movePopularOrder(fromIdx, Math.max(0, Math.min(popularOrder.length - 1, targetIdx)), srcCode);
        });
      }

      if (focusCodeAfterRender && cur.code === focusCodeAfterRender) {
        rowToFocus = row;
      }

      listEl.appendChild(row);

      // 1<=R<=5 且未过滤时，在第 6R-1 项后插入动态可视分界线
      if (!isSearching && quickRows >= 1 && quickRows <= 5 && fullIndex === visibleCount - 1) {
        const cutoff = document.createElement('div');
        cutoff.className = 'fx-sort-cutoff';
        cutoff.setAttribute('role', 'separator');
        cutoff.textContent = `以上直接展示在快捷区（前 ${visibleCount} 位）· 以下收起至「更多」`;
        listEl.appendChild(cutoff);
      }
    }

    if (rowToFocus) {
      rowToFocus.focus();
      if (typeof rowToFocus.scrollIntoView === 'function') {
        rowToFocus.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function openSortSheet() {
    closeRowsPopover();
    closeTrendPopoverImmediate();
    if (pickerState.open) closeCurrencyPicker({ restoreFocus: false });

    sortState.open = true;
    sortState.query = '';
    sortState.dragCode = null;

    const backdrop = $('fxSortBackdrop');
    const sheet = $('fxSortSheet');
    const searchEl = $('fxSortSearch');
    const trigger = $('openSortBtn');

    if (searchEl) searchEl.value = '';
    if (backdrop) backdrop.hidden = false;
    if (sheet) sheet.hidden = false;
    if (trigger) trigger.setAttribute('aria-expanded', 'true');

    renderSortSheet();
    if (searchEl) searchEl.focus();
  }

  function closeSortSheet(opts) {
    if (!sortState.open) return;
    sortState.open = false;
    sortState.query = '';
    sortState.dragCode = null;

    const backdrop = $('fxSortBackdrop');
    const sheet = $('fxSortSheet');
    const trigger = $('openSortBtn');

    if (backdrop) backdrop.hidden = true;
    if (sheet) sheet.hidden = true;
    if (trigger) trigger.setAttribute('aria-expanded', 'false');

    if (opts && opts.restoreFocus && trigger && typeof trigger.focus === 'function') {
      trigger.focus();
    }
  }

  // ---------- 交互动作 ----------
  function switchTab(tabName, focusSearch) {
    closeRowsPopover();
    closeTrendPopoverImmediate();
    if (pickerState.open) {
      closeCurrencyPicker({ restoreFocus: false });
    }
    if (sortState.open) {
      closeSortSheet({ restoreFocus: false });
    }

    const isConvert = tabName === 'convert';
    $('tabConvert').classList.toggle('active', isConvert);
    $('tabConvert').setAttribute('aria-selected', String(isConvert));
    $('tabRates').classList.toggle('active', !isConvert);
    $('tabRates').setAttribute('aria-selected', String(!isConvert));
    $('viewConvert').hidden = !isConvert;
    $('viewRates').hidden = isConvert;

    if (!isConvert && focusSearch) {
      setTimeout(() => $('ratesSearchInput').focus(), 0);
    }
  }

  function selectSourceCurrency(newCode, recordDebounced) {
    if (!FXC.isValidCurrency(newCode) || newCode === currency) return;
    // E2：源与目标同币种时保留全局目标不变，展示 1:1，不记历史
    const res = FXS.resolveCurrencyCollisionOnSourceChange(newCode, targetCurrency);
    currency = res.source;
    persistLastSelection('popup', true);
    renderFocusCards();
    renderRatesList();
    if (recordDebounced && !res.isSame) {
      scheduleCurrencyHistory();
    }
  }

  function selectTargetCurrency(newTarget) {
    if (!FXC.isValidCurrency(newTarget) || newTarget === targetCurrency) return;
    // E1：目标撞源时源币种自动互换为 oldTarget + Toast
    const res = FXS.resolveCurrencyCollisionOnTargetChange(currency, targetCurrency, newTarget);
    currency = res.source;
    targetCurrency = res.target;
    persistTargetCurrency();
    persistLastSelection('popup', true);
    renderAll();
    if (res.swapped) {
      showToast('源与目标币种已自动互换', '', 1800);
    }
    scheduleCurrencyHistory();
  }

  // ---------- v1.5.1 五路拖拽缩放（Pointer Events + screenX/screenY）、尺寸胶囊与双击复位 ----------
  function clearResizeHudTimers() {
    if (resizeState.hudFadeTimer) {
      clearTimeout(resizeState.hudFadeTimer);
      resizeState.hudFadeTimer = null;
    }
    if (resizeState.hudHideTimer) {
      clearTimeout(resizeState.hudHideTimer);
      resizeState.hudHideTimer = null;
    }
  }

  function showResizeHud(text, autoHideDelayMs) {
    const hud = $('fxResizeHud');
    if (!hud) return;
    clearResizeHudTimers();
    hud.textContent = text;
    hud.classList.remove('is-fading');
    hud.hidden = false;
    if (typeof autoHideDelayMs === 'number' && autoHideDelayMs > 0) {
      resizeState.hudFadeTimer = setTimeout(() => {
        hud.classList.add('is-fading');
        resizeState.hudFadeTimer = null;
        resizeState.hudHideTimer = setTimeout(() => {
          hud.hidden = true;
          hud.classList.remove('is-fading');
          resizeState.hudHideTimer = null;
        }, 170);
      }, autoHideDelayMs);
    }
  }

  function persistPopupSize(size) {
    const clean = FXS.sanitizePopupSize(size);
    writeLocalPopupSize(clean);
    FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.POPUP_SIZE]: clean });
    return clean;
  }

  function repositionOpenOverlays() {
    if (pickerState.open && pickerState.triggerEl) {
      positionCurrencyPicker(pickerState.triggerEl);
    }
    if (rowsPopoverState.open) {
      positionRowsPopover();
    }
    if (trendState.open && trendState.anchorEl) {
      positionTrendPopover(trendState.anchorEl);
    }
  }

  function resetPopupSizeToDefault() {
    resizeState.userAdjusted = true;
    resizeState.hasSavedSize = true;
    const clean = applyPopupSize(FXS.DEFAULT_POPUP_WIDTH, FXS.DEFAULT_POPUP_HEIGHT);
    persistPopupSize(clean);
    repositionOpenOverlays();
    showResizeHud(`${clean.width} × ${clean.height} · 默认`, 850);
  }

  function computeNextPopupSize(dir, startW, startH, dx, dy) {
    let nextW = startW;
    let nextH = startH;
    if (dir === 'sw') {
      nextW = startW - dx;
      nextH = startH + dy;
    } else if (dir === 'w') {
      nextW = startW - dx;
    } else if (dir === 's') {
      nextH = startH + dy;
    } else if (dir === 'se') {
      nextW = startW + dx;
      nextH = startH + dy;
    } else if (dir === 'e') {
      nextW = startW + dx;
    }
    return FXS.sanitizePopupSize({ width: nextW, height: nextH });
  }

  function finishResizeDrag(e) {
    if (!resizeState.dragging) return;
    if (e && typeof e.pointerId === 'number' && e.pointerId !== resizeState.pointerId) return;
    if (e) e.stopPropagation();
    const handleEl = resizeState.activeHandle;
    const pid = resizeState.pointerId;
    resizeState.dragging = false;
    resizeState.dir = null;
    resizeState.pointerId = null;
    resizeState.activeHandle = null;
    document.body.classList.remove('fx-resizing');
    delete document.body.dataset.resizeDir;
    if (handleEl) {
      handleEl.classList.remove('is-dragging');
      try {
        if (typeof pid === 'number' && handleEl.hasPointerCapture && handleEl.hasPointerCapture(pid)) {
          handleEl.releasePointerCapture(pid);
        }
      } catch (_) {
        // ignore
      }
    }
    const finalSize = persistPopupSize({ width: resizeState.width, height: resizeState.height });
    repositionOpenOverlays();
    showResizeHud(`${finalSize.width} × ${finalSize.height}`, 450);
  }

  function bindResizeHandles() {
    const handleDefs = [
      { id: 'fxResizeGripBL', dir: 'sw', allowReset: true },
      { id: 'fxResizeEdgeL', dir: 'w', allowReset: false },
      { id: 'fxResizeEdgeB', dir: 's', allowReset: false },
      { id: 'fxResizeGripBR', dir: 'se', allowReset: true },
      { id: 'fxResizeEdgeR', dir: 'e', allowReset: false }
    ];

    handleDefs.forEach(({ id, dir, allowReset }) => {
      const el = $(id);
      if (!el) return;

      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (typeof e.button === 'number' && e.button !== 0) return;
        e.preventDefault();

        resizeState.dragging = true;
        resizeState.dir = dir;
        resizeState.pointerId = e.pointerId;
        resizeState.activeHandle = el;
        resizeState.startScreenX = e.screenX;
        resizeState.startScreenY = e.screenY;
        resizeState.startW = resizeState.width;
        resizeState.startH = resizeState.height;
        resizeState.userAdjusted = true;
        resizeState.hasSavedSize = true;

        document.body.classList.add('fx-resizing');
        document.body.dataset.resizeDir = dir;
        el.classList.add('is-dragging');

        try {
          if (typeof el.setPointerCapture === 'function') {
            el.setPointerCapture(e.pointerId);
          }
        } catch (_) {
          // ignore synthetic pointer events without active pointer
        }

        showResizeHud(`${resizeState.width} × ${resizeState.height}`);
      });

      el.addEventListener('pointermove', (e) => {
        if (!resizeState.dragging || resizeState.activeHandle !== el) return;
        if (typeof e.pointerId === 'number' && e.pointerId !== resizeState.pointerId) return;
        e.stopPropagation();
        const dx = e.screenX - resizeState.startScreenX;
        const dy = e.screenY - resizeState.startScreenY;
        const next = computeNextPopupSize(dir, resizeState.startW, resizeState.startH, dx, dy);
        const clean = applyPopupSize(next.width, next.height);
        showResizeHud(`${clean.width} × ${clean.height}`);
        repositionOpenOverlays();
      });

      el.addEventListener('pointerup', finishResizeDrag);
      el.addEventListener('pointercancel', finishResizeDrag);

      el.addEventListener('click', (e) => {
        e.stopPropagation();
      });

      el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (allowReset) {
          resetPopupSizeToDefault();
        }
      });

      if (id === 'fxResizeGripBL') {
        el.addEventListener('keydown', (e) => {
          const step = e.shiftKey ? 32 : 16;
          if (e.key === 'Enter' || e.key === ' ' || e.key === '0') {
            e.preventDefault();
            e.stopPropagation();
            resetPopupSizeToDefault();
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            const dW = e.key === 'ArrowLeft' ? step : (e.key === 'ArrowRight' ? -step : 0);
            const dH = e.key === 'ArrowDown' ? step : (e.key === 'ArrowUp' ? -step : 0);
            resizeState.userAdjusted = true;
            resizeState.hasSavedSize = true;
            const clean = applyPopupSize(resizeState.width + dW, resizeState.height + dH);
            persistPopupSize(clean);
            repositionOpenOverlays();
            showResizeHud(`${clean.width} × ${clean.height}`, 650);
          }
        });
      }
    });

    // 兜底监听 window 级 pointermove/pointerup，兼容未触发 setPointerCapture 的合成事件
    window.addEventListener('pointermove', (e) => {
      if (!resizeState.dragging) return;
      if (typeof e.pointerId === 'number' && e.pointerId !== resizeState.pointerId) return;
      if (resizeState.activeHandle && e.target === resizeState.activeHandle) return;
      const dx = e.screenX - resizeState.startScreenX;
      const dy = e.screenY - resizeState.startScreenY;
      const next = computeNextPopupSize(resizeState.dir, resizeState.startW, resizeState.startH, dx, dy);
      const clean = applyPopupSize(next.width, next.height);
      showResizeHud(`${clean.width} × ${clean.height}`);
      repositionOpenOverlays();
    });
    window.addEventListener('pointerup', finishResizeDrag);
    window.addEventListener('pointercancel', finishResizeDrag);
    window.addEventListener('resize', () => {
      syncStandaloneTestViewportIfNeeded();
      repositionOpenOverlays();
    });
  }

  function bindEvents() {
    bindResizeHandles();
    const amountInput = $('amountInput');

    amountInput.addEventListener('keydown', (e) => {
      if (e.key === '-' || e.key === '+' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        return;
      }
      if (e.key === 'Enter') {
        flushPendingHistory();
      }
    });

    amountInput.addEventListener('input', () => {
      const sanitized = FXS.sanitizeMainAmountInput(amountInput.value);
      if (amountInput.value !== sanitized.text) {
        amountInput.value = sanitized.text;
      }
      amountInputText = sanitized.text;
      if (sanitized.clamped) {
        showToast('已达最大输入上限 99,999,999,999', 'warn', 1800);
      }

      if (sanitized.value === null) {
        amount = NaN;
        pendingHistoryDirty = false;
        renderFocusCards();
        renderCommonAmounts();
        return;
      }

      amount = sanitized.value;
      persistLastSelection('popup', true);
      renderFocusCards();
      renderCommonAmounts();

      if (amount > 0 && currency !== targetCurrency) {
        scheduleInputHistory();
      } else {
        pendingHistoryDirty = false;
      }
    });

    amountInput.addEventListener('blur', () => {
      flushPendingHistory();
    });

    amountInput.addEventListener('paste', (e) => {
      const rawText = (e.clipboardData && e.clipboardData.getData('text')) || '';
      if (!rawText) return;
      const parsed = FXS.parsePastedAmountAndCurrency(rawText, FXP);
      if (!parsed.ok) {
        e.preventDefault();
        showToast(parsed.message || '粘贴内容不含有效金额', 'warn', 2000);
        return;
      }
      e.preventDefault();
      amount = parsed.value;
      amountInputText = parsed.text;
      amountInput.value = amountInputText;

      if (parsed.currency && FXC.isValidCurrency(parsed.currency)) {
        const res = FXS.resolveCurrencyCollisionOnSourceChange(parsed.currency, targetCurrency);
        currency = res.source;
      }
      persistLastSelection('popup', true);
      if (amount > 0 && currency !== targetCurrency) {
        commitRecentRecord(amount, currency, targetCurrency);
      }
      renderAll();
    });

    // 行数步进与速选气泡
    $('rowsDecBtn').addEventListener('click', () => {
      closeRowsPopover();
      if (quickRows > FXS.MIN_QUICK_ROWS) {
        setQuickRows(quickRows - 1, true);
      }
    });

    $('rowsIncBtn').addEventListener('click', () => {
      closeRowsPopover();
      if (quickRows < FXS.MAX_QUICK_ROWS) {
        setQuickRows(quickRows + 1, true);
      }
    });

    $('rowsValBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (rowsPopoverState.open) {
        closeRowsPopover();
      } else {
        openRowsPopover();
      }
    });

    // 排序浮层绑定
    $('openSortBtn').addEventListener('click', openSortSheet);
    $('fxSortBackdrop').addEventListener('click', () => closeSortSheet({ restoreFocus: true }));
    $('fxSortClose').addEventListener('click', () => closeSortSheet({ restoreFocus: true }));
    $('fxSortDoneBtn').addEventListener('click', () => closeSortSheet({ restoreFocus: true }));

    const sortSearch = $('fxSortSearch');
    sortSearch.addEventListener('input', (e) => {
      sortState.query = e.target.value;
      renderSortSheet();
    });

    $('fxSortSearchClear').addEventListener('click', () => {
      sortState.query = '';
      sortSearch.value = '';
      renderSortSheet();
      sortSearch.focus();
    });

    $('fxSortResetBtn').addEventListener('click', () => {
      popularOrder = FXC.DEFAULT_POPULAR_ORDER.slice();
      persistPopularOrder();
      buildQuickGrid();
      renderRatesList();
      renderSortSheet();
      showToast('已恢复默认币种顺序', '', 1600);
    });

    // 选币弹层触发器
    const targetCurBtn = $('targetCurBtn');
    targetCurBtn.addEventListener('click', () => {
      openCurrencyPicker('target', targetCurBtn);
    });

    const ratesTargetBtn = $('ratesTargetBtn');
    ratesTargetBtn.addEventListener('click', () => {
      openCurrencyPicker('target', ratesTargetBtn);
    });

    const sourceTrigger = $('sourceTrigger');
    sourceTrigger.addEventListener('click', () => {
      openCurrencyPicker('source', sourceTrigger);
    });

    $('fxPickerBackdrop').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeCurrencyPicker({ restoreFocus: true });
    });

    $('fxPickerClose').addEventListener('click', () => {
      closeCurrencyPicker({ restoreFocus: true });
    });

    const pickerSearch = $('fxPickerSearch');
    pickerSearch.addEventListener('compositionstart', () => {
      pickerState.isComposing = true;
    });
    pickerSearch.addEventListener('compositionend', () => {
      pickerState.isComposing = false;
      pickerState.lastCompositionEndAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    });
    pickerSearch.addEventListener('input', (e) => {
      pickerState.query = e.target.value;
      renderPickerList({ scrollToSelected: false });
    });

    $('fxPickerSearchClear').addEventListener('click', () => {
      pickerState.query = '';
      pickerSearch.value = '';
      renderPickerList({ scrollToSelected: true });
      pickerSearch.focus();
    });

    // Hover 走势 Popover 本体移入保持不关闭
    const trendPop = $('fxTrendPopover');
    trendPop.addEventListener('mouseenter', () => {
      cancelPendingTrendLeave();
    });
    trendPop.addEventListener('mouseleave', () => {
      if (!trendState.pinnedByClick) {
        scheduleTrendPopoverClose();
      }
    });

    // 全局点击外部收起轻量浮层（行数气泡 / Hover 走势 Popover）
    document.addEventListener('click', (e) => {
      if (rowsPopoverState.open) {
        const pop = $('fxRowsPopover');
        const valBtn = $('rowsValBtn');
        if (pop && !pop.contains(e.target) && valBtn && !valBtn.contains(e.target)) {
          closeRowsPopover();
        }
      }
      if (trendState.open) {
        const pop = $('fxTrendPopover');
        if (pop && !pop.contains(e.target) && (!trendState.anchorEl || !trendState.anchorEl.contains(e.target))) {
          closeTrendPopoverImmediate();
        }
      }
    });

    // 全局键盘（Picker / SortSheet / RowsPopover / TrendPopover）
    document.addEventListener('keydown', (e) => {
      if (pickerState.open) {
        handlePickerKeydown(e);
        return;
      }
      if (sortState.open && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeSortSheet({ restoreFocus: true });
        return;
      }
      if (rowsPopoverState.open && e.key === 'Escape') {
        e.preventDefault();
        closeRowsPopover();
        $('rowsValBtn').focus();
        return;
      }
      if (trendState.open && e.key === 'Escape') {
        e.preventDefault();
        closeTrendPopoverImmediate();
      }
    });

    $('pageAutoToggle').addEventListener('change', (e) => {
      FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.PAGE_AUTO]: Boolean(e.target.checked) });
    });

    $('refreshBtn').addEventListener('click', handleForceRefreshClick);

    $('tabConvert').addEventListener('click', () => switchTab('convert', false));
    $('tabRates').addEventListener('click', () => switchTab('rates', false));

    $('copyResultBtn').addEventListener('click', () => {
      const btn = $('copyResultBtn');
      const copyVal = btn.dataset.copyVal;
      if (!copyVal || btn.disabled) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(copyVal).then(() => {
          btn.classList.add('is-copied');
          if (copyTimer) clearTimeout(copyTimer);
          copyTimer = setTimeout(() => {
            btn.classList.remove('is-copied');
            copyTimer = null;
          }, 1500);
        }).catch(() => {
          showToast('复制失败，请手动选中复制', 'warn', 1800);
        });
      }
    });

    // E10：清空仅删除未固定项并保留 4s 撤销
    $('clearRecentBtn').addEventListener('click', () => {
      const { list: kept, removed } = FXS.clearUnpinnedRecentHistory(recentHistory);
      if (removed.length === 0) return;
      const prevSnapshot = recentHistory.slice();
      recentHistory = kept;
      FXS.safeSetRecentHistory(recentHistory);
      triggerUndoWindow(prevSnapshot, `已清空 ${removed.length} 条未固定记录`);
      renderRecentHistory();
    });

    $('recentUndoBtn').addEventListener('click', () => {
      if (!undoState) return;
      recentHistory = FXS.sanitizeRecentHistory(undoState.snapshot);
      clearUndoState();
      FXS.safeSetRecentHistory(recentHistory);
      renderRecentHistory();
    });

    $('resetAmountsBtn').addEventListener('click', resetCommonAmountsToDefault);

    $('ratesSearchInput').addEventListener('input', (e) => {
      ratesSearchKeyword = e.target.value;
      renderRatesList();
    });

    $('ratesSearchClear').addEventListener('click', () => {
      ratesSearchKeyword = '';
      $('ratesSearchInput').value = '';
      renderRatesList();
      $('ratesSearchInput').focus();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPendingHistory();
      }
    });
    window.addEventListener('pagehide', flushPendingHistory);

    // 实时响应后台 fx-cache 更新 -> 列表重算 + 300ms 微闪
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes[FXS.KEYS.CACHE] && changes[FXS.KEYS.CACHE].newValue) {
          if (applyCacheObject(changes[FXS.KEYS.CACHE].newValue, 'live')) {
            renderAll({ flashRecentRates: true });
          }
        }
      });
    }
  }

  // ---------- 初始化 ----------
  document.addEventListener('DOMContentLoaded', async () => {
    bindEvents();

    const stored = await FXS.safeStorageGet([
      FXS.KEYS.CACHE,
      FXS.KEYS.LAST,
      FXS.KEYS.PAGE_AUTO,
      FXS.KEYS.TARGET,
      FXS.KEYS.RECENT,
      FXS.KEYS.CUSTOM_AMOUNTS,
      FXS.KEYS.QUICK_ROWS,
      FXS.KEYS.POPULAR_ORDER,
      FXS.KEYS.POPUP_SIZE
    ]);

    const storedPopupSize = stored[FXS.KEYS.POPUP_SIZE];
    if (isRawPopupSizeValid(storedPopupSize)) {
      const cleanStoredSize = FXS.sanitizePopupSize(storedPopupSize);
      resizeState.hasSavedSize = true;
      if (!resizeState.userAdjusted && (cleanStoredSize.width !== resizeState.width || cleanStoredSize.height !== resizeState.height)) {
        applyPopupSize(cleanStoredSize.width, cleanStoredSize.height);
      }
      writeLocalPopupSize(cleanStoredSize);
    } else if (initialLocalPopupSize) {
      FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.POPUP_SIZE]: initialLocalPopupSize });
    }
    syncBodySizeBands(resizeState.width, resizeState.height);

    const cache = stored[FXS.KEYS.CACHE];
    const isTodayValid = FXS.isCacheValidForToday(cache);
    if (FXS.isCacheUsable(cache)) {
      applyCacheObject(cache, 'cache');
    }

    if (FXC.isValidCurrency(stored[FXS.KEYS.TARGET])) {
      targetCurrency = stored[FXS.KEYS.TARGET];
    }

    quickRows = FXS.resolveQuickRows(stored[FXS.KEYS.QUICK_ROWS]);
    popularOrder = FXS.resolvePopularOrder(stored[FXS.KEYS.POPULAR_ORDER]);
    document.body.dataset.quickRows = String(quickRows);

    recentHistory = FXS.sanitizeRecentHistory(stored[FXS.KEYS.RECENT]);
    customAmounts = FXS.resolveCustomAmounts(stored[FXS.KEYS.CUSTOM_AMOUNTS]);

    const last = stored[FXS.KEYS.LAST];
    if (last && typeof last === 'object') {
      if (FXC.isValidCurrency(last.currency)) {
        currency = last.currency;
      }
      if (typeof last.amount === 'number' && Number.isFinite(last.amount) && last.amount >= 0) {
        amount = Math.min(last.amount, FXS.MAX_AMOUNT);
        amountInputText = amount === 0 ? '0' : (FXS.normalizeAmount(amount) || String(amount));
      }

      if (
        last.source === 'selection' &&
        !last.syncConsumed &&
        last.timestamp &&
        Date.now() - last.timestamp < 60000
      ) {
        const notice = $('syncNotice');
        if (notice) {
          notice.hidden = false;
          if (syncNoticeTimer) clearTimeout(syncNoticeTimer);
          syncNoticeTimer = setTimeout(() => {
            notice.hidden = true;
            syncNoticeTimer = null;
          }, 3000);
        }

        if (amount > 0 && currency !== targetCurrency) {
          recentHistory = FXS.upsertRecentHistory(recentHistory, {
            amount,
            from: currency,
            to: targetCurrency,
            updatedAt: Date.now()
          });
          FXS.safeSetRecentHistory(recentHistory);
        }

        FXS.safeStorageSetWithQuotaGuard({
          [FXS.KEYS.LAST]: Object.assign({}, last, { syncConsumed: true })
        });
      }
    }

    $('pageAutoToggle').checked = stored[FXS.KEYS.PAGE_AUTO] === true;
    $('amountInput').value = amountInputText;

    renderRowsStepper();
    buildQuickGrid();
    renderAll();

    if (!isTodayValid) {
      ensureDailyRatesInBackground();
    }
  });
})();
