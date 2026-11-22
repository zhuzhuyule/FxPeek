'use strict';

(function () {
  const FXC = globalThis.FXCurrencies;
  const FXS = globalThis.FXStorage;
  const FXP = globalThis.FXParser;

  const $ = (id) => document.getElementById(id);

  // ---------- 状态 ----------
  let rates = Object.assign({}, FXC.FALLBACK.rates);
  let rateDate = FXC.FALLBACK.date;
  let rateFetchedAt = 0;
  let rateSource = 'fallback'; // 'live' | 'cache' | 'fallback'
  let rateProvider = 'fallback';
  let staleCodes = [];

  let currency = 'USD';
  let targetCurrency = 'CNY';
  let amount = 100;
  let amountInputText = '100';

  let recentHistory = [];
  let customAmounts = FXC.DEFAULT_COMMON_AMOUNTS.slice();
  let isAddingAmount = false;
  let ratesSearchKeyword = '';

  // 强制刷新状态机：'idle' | 'loading' | 'cooldown' | 'error'
  let refreshState = 'idle';
  let refreshCooldownTimer = null;
  let refreshSuccessTimer = null;
  let toastTimer = null;
  let copyTimer = null;
  let syncNoticeTimer = null;

  // 最近使用防抖与清空撤销
  let inputHistoryTimer = null;
  let currencyHistoryTimer = null;
  let pendingHistoryDirty = false;
  let undoRecentSnapshot = null;
  let undoRecentTimer = null;

  // ---------- 轻提示（CLS=0） ----------
  function showToast(message, variant, durationMs) {
    const el = $('fxToast');
    if (!el) return;
    if (toastTimer) clearTimeout(toastTimer);
    el.textContent = message;
    el.className = 'fx-toast' + (variant ? ` is-${variant}` : '');
    el.hidden = false;
    toastTimer = setTimeout(() => {
      el.hidden = true;
      toastTimer = null;
    }, durationMs || 2200);
  }

  // ---------- 工具渲染 ----------
  function setFlagSlot(slotEl, code) {
    if (!slotEl) return;
    slotEl.textContent = '';
    slotEl.appendChild(FXC.createFlagEl(document, code));
  }

  function applySymBadge(el, symbol) {
    if (!el) return;
    el.textContent = symbol;
    el.dataset.symLen = FXC.symLenTier(symbol);
  }

  // ---------- 存储同步 ----------
  function persistLastSelection(source, syncConsumed) {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return;
    FXS.safeStorageSet({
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
    FXS.safeStorageSet({
      [FXS.KEYS.TARGET]: targetCurrency
    });
  }

  function clearUndoState() {
    if (undoRecentTimer) {
      clearTimeout(undoRecentTimer);
      undoRecentTimer = null;
    }
    undoRecentSnapshot = null;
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

  // ---------- 后台通信（每日自然日缓存 + 强制刷新） ----------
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
      renderAll();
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
      renderAll();

      // loading -> cooldown (闪 ✓ 1s + 3000ms 节流)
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
      // 双源失败：保旧缓存不清空页面，无冷却可立即重试
      refreshState = 'error';
      setRefreshBtnVisual('idle');
      showToast('刷新失败，已保留当前汇率（点击可重试）', 'warn', 3500);
      setTimeout(() => {
        if (refreshState === 'error') refreshState = 'idle';
      }, 3500);
    }
  }

  // ---------- 渲染各模块 ----------
  function initSelectors() {
    // 1. 目标货币下拉框（9 高频置顶 + <optgroup label="更多币种"> 26 种，符号前置 + 国旗）
    const targetSelect = $('targetCurSelect');
    targetSelect.textContent = '';

    const prioritySet = new Set(FXC.PRIORITY_TARGET_CODES);
    for (let i = 0; i < FXC.PRIORITY_TARGET_CODES.length; i++) {
      const code = FXC.PRIORITY_TARGET_CODES[i];
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = FXC.formatCurrencyOption(code);
      targetSelect.appendChild(opt);
    }

    const moreGroup = document.createElement('optgroup');
    moreGroup.label = '更多币种';
    for (let i = 0; i < FXC.ALL_CURRENCIES.length; i++) {
      const c = FXC.ALL_CURRENCIES[i];
      if (prioritySet.has(c.code)) continue;
      const opt = document.createElement('option');
      opt.value = c.code;
      opt.textContent = FXC.formatCurrencyOption(c.code);
      moreGroup.appendChild(opt);
    }
    targetSelect.appendChild(moreGroup);

    // 2. 源币种下拉框（全量 35 种，符号前置 + 国旗）
    const sourceSelect = $('sourceCurSelect');
    sourceSelect.textContent = '';
    for (let i = 0; i < FXC.ALL_CURRENCIES.length; i++) {
      const c = FXC.ALL_CURRENCIES[i];
      const opt = document.createElement('option');
      opt.value = c.code;
      opt.textContent = FXC.formatCurrencyOption(c.code);
      sourceSelect.appendChild(opt);
    }
  }

  function buildQuickGrid() {
    const grid = $('currencyGrid');
    grid.textContent = '';

    for (let i = 0; i < FXC.POPULAR_CODES.length; i++) {
      const code = FXC.POPULAR_CODES[i];
      const c = FXC.findCurrency(code);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-quick-item';
      btn.dataset.code = c.code;
      btn.title = `${c.symbol} ${c.code} ${c.name}`;

      const sym = document.createElement('span');
      sym.className = 'fx-sym-badge';
      applySymBadge(sym, c.symbol);

      const flag = FXC.createFlagEl(document, c.code);

      const codeEl = document.createElement('span');
      codeEl.className = 'fx-quick-code';
      codeEl.textContent = c.code;

      btn.appendChild(sym);
      btn.appendChild(flag);
      btn.appendChild(codeEl);

      btn.addEventListener('click', () => {
        selectSourceCurrency(c.code, true);
      });

      grid.appendChild(btn);
    }

    // 第 12 格：「+ 全部35 ▾」收口 3×4 满格
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'fx-quick-more';
    moreBtn.textContent = '+ 全部35 ▾';
    moreBtn.title = '查看或选择全部 35 种货币';
    moreBtn.addEventListener('click', () => {
      const sel = $('sourceCurSelect');
      try {
        sel.focus();
        if (typeof sel.showPicker === 'function') {
          sel.showPicker();
          return;
        }
      } catch (e) {
        // showPicker 不可用时降级到汇率一览 Tab 并聚焦搜索框
      }
      switchTab('rates', true);
    });
    grid.appendChild(moreBtn);
  }

  function renderFocusCards() {
    const srcCur = FXC.findCurrency(currency);
    const tgtCur = FXC.findCurrency(targetCurrency);

    applySymBadge($('sourceSymBadge'), srcCur.symbol);
    setFlagSlot($('sourceFlagSlot'), srcCur.code);
    $('sourceCodeText').textContent = srcCur.code;
    $('sourceNameText').textContent = srcCur.name;
    $('sourceCurSelect').value = srcCur.code;
    $('targetCurSelect').value = tgtCur.code;

    applySymBadge($('resultSymBadge'), tgtCur.symbol);
    setFlagSlot($('resultFlagSlot'), tgtCur.code);
    $('resultLabel').textContent = `约合${tgtCur.name} · ${tgtCur.code}`;

    const valEl = $('resultValue');
    const copyBtn = $('copyResultBtn');
    const rateEl = $('rateLine');

    const isEmpty = amountInputText.trim() === '';
    const isSame = currency === targetCurrency;

    if (isEmpty || !Number.isFinite(amount)) {
      valEl.textContent = '—';
      valEl.classList.remove('is-long', 'is-xlong');
      copyBtn.disabled = true;
    } else {
      const converted = isSame ? amount : FXC.convertAmount(rates, amount, currency, targetCurrency);
      const digits = tgtCur.decimals;
      const formatted = FXC.fmtAmount(converted, digits);
      valEl.textContent = formatted;
      valEl.classList.toggle('is-long', formatted.length > 10 && formatted.length <= 14);
      valEl.classList.toggle('is-xlong', formatted.length > 14);
      copyBtn.disabled = false;
      copyBtn.dataset.copyVal = formatted;
    }

    if (isSame) {
      rateEl.textContent = '源与目标币种相同（1:1）';
    } else {
      const oneRate = FXC.getExchangeRate(rates, currency, targetCurrency);
      rateEl.textContent = `1 ${currency} ≈ ${FXC.fmtRate(oneRate)} ${targetCurrency}`;
    }

    // 同步快捷币种激活态
    const quickItems = $('currencyGrid').querySelectorAll('.fx-quick-item');
    for (let i = 0; i < quickItems.length; i++) {
      const item = quickItems[i];
      item.classList.toggle('active', item.dataset.code === currency);
    }
  }

  function renderRecentHistory() {
    const emptyBar = $('recentEmptyBar');
    const undoBar = $('recentUndoBar');
    const content = $('recentContent');
    const listEl = $('recentList');
    const titleEl = $('recentTitle');

    if (undoRecentSnapshot && recentHistory.length === 0) {
      emptyBar.hidden = true;
      undoBar.hidden = false;
      content.hidden = true;
      return;
    }

    undoBar.hidden = true;

    if (recentHistory.length === 0) {
      emptyBar.hidden = false;
      content.hidden = true;
      return;
    }

    emptyBar.hidden = true;
    content.hidden = false;
    titleEl.textContent = `最近使用 (${recentHistory.length}/${FXS.MAX_RECENT})`;
    listEl.textContent = '';

    for (let i = 0; i < recentHistory.length; i++) {
      const item = recentHistory[i];
      const fromCur = FXC.findCurrency(item.from);
      const toCur = FXC.findCurrency(item.to);
      // 严禁读取历史过时折算值：始终按当前有效汇率实时重算
      const liveConverted = FXC.convertAmount(rates, item.amount, item.from, item.to);
      const fromDigits = Number.isInteger(item.amount) ? 0 : Math.min(2, (String(item.amount).split('.')[1] || '').length);
      const formattedFrom = FXC.fmtAmount(item.amount, fromDigits);
      const formattedTo = FXC.fmtAmount(liveConverted, toCur.decimals);

      const row = document.createElement('div');
      row.className = 'fx-recent-row';
      row.setAttribute('role', 'listitem');
      row.tabIndex = 0;
      row.title = `点击回填：${fromCur.symbol} ${formattedFrom} (${item.from}) → ${toCur.symbol} ${formattedTo} (${item.to})`;

      const fromSym = document.createElement('span');
      fromSym.className = 'fx-recent-sym';
      applySymBadge(fromSym, fromCur.symbol);

      const fromFlag = FXC.createFlagEl(document, item.from);

      const fromAmt = document.createElement('span');
      fromAmt.className = 'fx-recent-amount';
      fromAmt.textContent = formattedFrom;

      const arrow = document.createElement('span');
      arrow.className = 'fx-recent-arrow';
      arrow.textContent = '→';
      arrow.setAttribute('aria-hidden', 'true');

      const toSym = document.createElement('span');
      toSym.className = 'fx-recent-sym';
      applySymBadge(toSym, toCur.symbol);

      const toFlag = FXC.createFlagEl(document, item.to);

      const toAmt = document.createElement('span');
      toAmt.className = 'fx-recent-converted';
      toAmt.textContent = formattedTo;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'fx-recent-del';
      delBtn.textContent = '×';
      delBtn.title = '删除此记录';
      delBtn.setAttribute('aria-label', '删除此记录');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        recentHistory = FXS.removeRecentHistory(recentHistory, item.key);
        FXS.safeSetRecentHistory(recentHistory);
        renderRecentHistory();
      });

      const applyRecord = () => {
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
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          applyRecord();
        }
      });

      row.appendChild(fromSym);
      row.appendChild(fromFlag);
      row.appendChild(fromAmt);
      row.appendChild(arrow);
      row.appendChild(toSym);
      row.appendChild(toFlag);
      row.appendChild(toAmt);
      row.appendChild(delBtn);

      listEl.appendChild(row);
    }
  }

  function renderCommonAmounts(flashVal) {
    const grid = $('amountChips');
    const resetBtn = $('resetAmountsBtn');
    const defaultSet = new Set(FXC.DEFAULT_COMMON_AMOUNTS);

    resetBtn.hidden = FXS.isCustomAmountsDefault(customAmounts);
    grid.textContent = '';

    const hasInput = amountInputText.trim() !== '' && Number.isFinite(amount);

    for (let i = 0; i < customAmounts.length; i++) {
      const n = customAmounts[i];
      const isDefault = defaultSet.has(n);
      const isActive = hasInput && Math.abs(amount - n) < 1e-9;

      const chip = document.createElement('div');
      chip.className = 'fx-amount-chip' + (isDefault ? '' : ' is-custom') + (isActive ? ' active' : '');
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
        FXS.safeStorageSet({ [FXS.KEYS.CUSTOM_AMOUNTS]: customAmounts });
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
        FXS.safeStorageSet({ [FXS.KEYS.CUSTOM_AMOUNTS]: customAmounts });
        // 严禁覆盖当前主输入框金额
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
      addBtn.textContent = '+ 添加';
      const atLimit = customAmounts.length >= FXS.MAX_CUSTOM_AMOUNTS;
      addBtn.disabled = atLimit;
      addBtn.title = atLimit ? `最多添加 ${FXS.MAX_CUSTOM_AMOUNTS} 个常用价` : '添加自定义常用价';
      addBtn.addEventListener('click', () => {
        if (customAmounts.length >= FXS.MAX_CUSTOM_AMOUNTS) return;
        isAddingAmount = true;
        renderCommonAmounts();
      });
      grid.appendChild(addBtn);
    }
  }

  function renderRatesList() {
    const listEl = $('ratesList');
    const clearBtn = $('ratesSearchClear');
    const kw = ratesSearchKeyword.trim().toLowerCase();
    clearBtn.hidden = kw.length === 0;
    listEl.textContent = '';

    const tgtCur = FXC.findCurrency(targetCurrency);

    const filtered = FXC.ALL_CURRENCIES.filter((c) => {
      if (c.code === targetCurrency) return false;
      if (!kw) return true;
      if (c.code.toLowerCase().includes(kw)) return true;
      if (c.name.toLowerCase().includes(kw)) return true;
      if (c.symbol.toLowerCase().includes(kw)) return true;
      if (Array.isArray(c.zh) && c.zh.some((z) => z.toLowerCase().includes(kw))) return true;
      return false;
    });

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
      sym.className = 'fx-sym-badge fx-rates-sym';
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

  function renderAll() {
    renderFocusCards();
    renderRecentHistory();
    renderCommonAmounts();
    renderRatesList();
    renderFooter();
  }

  // ---------- 交互动作 ----------
  function switchTab(tabName, focusSearch) {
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
    if (!FXC.isValidCurrency(newCode)) return;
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
    if (!FXC.isValidCurrency(newTarget)) return;
    const res = FXS.resolveCurrencyCollisionOnTargetChange(currency, targetCurrency, newTarget);
    currency = res.source;
    targetCurrency = res.target;
    persistTargetCurrency();
    persistLastSelection('popup', true);
    renderAll();
    scheduleCurrencyHistory();
  }

  function bindEvents() {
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
        // 空输入：不破坏 fx-last、不写历史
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

    $('sourceCurSelect').addEventListener('change', (e) => {
      selectSourceCurrency(e.target.value, true);
    });

    $('targetCurSelect').addEventListener('change', (e) => {
      selectTargetCurrency(e.target.value);
    });

    $('pageAutoToggle').addEventListener('change', (e) => {
      FXS.safeStorageSet({ [FXS.KEYS.PAGE_AUTO]: Boolean(e.target.checked) });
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

    $('clearRecentBtn').addEventListener('click', () => {
      if (recentHistory.length === 0) return;
      undoRecentSnapshot = recentHistory.slice();
      recentHistory = [];
      FXS.safeSetRecentHistory([]);
      renderRecentHistory();

      if (undoRecentTimer) clearTimeout(undoRecentTimer);
      undoRecentTimer = setTimeout(() => {
        undoRecentSnapshot = null;
        undoRecentTimer = null;
        renderRecentHistory();
      }, 4000);
    });

    $('recentUndoBtn').addEventListener('click', () => {
      if (!undoRecentSnapshot) return;
      recentHistory = undoRecentSnapshot.slice();
      clearUndoState();
      FXS.safeSetRecentHistory(recentHistory);
      renderRecentHistory();
    });

    $('resetAmountsBtn').addEventListener('click', () => {
      customAmounts = FXC.DEFAULT_COMMON_AMOUNTS.slice();
      isAddingAmount = false;
      FXS.safeStorageSet({ [FXS.KEYS.CUSTOM_AMOUNTS]: customAmounts });
      renderCommonAmounts();
    });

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

    // 兜底 flush：关窗或隐藏前确保最后一次输入落盘
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPendingHistory();
      }
    });
    window.addEventListener('pagehide', flushPendingHistory);

    // 响应后台定时同步或跨页更新
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes[FXS.KEYS.CACHE] && changes[FXS.KEYS.CACHE].newValue) {
          if (applyCacheObject(changes[FXS.KEYS.CACHE].newValue, 'live')) {
            renderAll();
          }
        }
      });
    }
  }

  // ---------- 初始化 ----------
  document.addEventListener('DOMContentLoaded', async () => {
    initSelectors();
    buildQuickGrid();
    bindEvents();

    const stored = await FXS.safeStorageGet([
      FXS.KEYS.CACHE,
      FXS.KEYS.LAST,
      FXS.KEYS.PAGE_AUTO,
      FXS.KEYS.TARGET,
      FXS.KEYS.RECENT,
      FXS.KEYS.CUSTOM_AMOUNTS
    ]);

    const cache = stored[FXS.KEYS.CACHE];
    const isTodayValid = FXS.isCacheValidForToday(cache);
    if (FXS.isCacheUsable(cache)) {
      applyCacheObject(cache, 'cache');
    }

    if (FXC.isValidCurrency(stored[FXS.KEYS.TARGET])) {
      targetCurrency = stored[FXS.KEYS.TARGET];
    }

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

      // 仅在 60 秒内网页划选首次消费时展示「已同步」并写入 1 条历史（修复 v1.2.0 弹窗自改误弹）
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

        FXS.safeStorageSet({
          [FXS.KEYS.LAST]: Object.assign({}, last, { syncConsumed: true })
        });
      }
    }

    $('pageAutoToggle').checked = stored[FXS.KEYS.PAGE_AUTO] === true;
    $('amountInput').value = amountInputText;

    renderAll();

    // 每日自然日缓存：同自然日有效时 0 网络请求；仅跨自然日或无有效缓存时静默拉取 1 次
    if (!isTodayValid) {
      ensureDailyRatesInBackground();
    }
  });
})();
