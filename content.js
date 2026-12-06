'use strict';

(function () {
  const FXC = globalThis.FXCurrencies;
  const FXS = globalThis.FXStorage;
  const FXP = globalThis.FXParser;

  if (!FXC || !FXS || !FXP) return;

  const MAX_BADGES = 300;
  const CONTAINER_SELECTOR = 'span, div, p, strong, b, em, i, a, td, li, dd, ins, data, small, h1, h2, h3, h4, button';
  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT',
    'OPTION', 'CODE', 'PRE', 'KBD', 'SVG', 'CANVAS', 'HEAD', 'TITLE', 'IFRAME'
  ]);

  // ---------- 运行时状态 ----------
  let rates = Object.assign({}, FXC.FALLBACK.rates);
  let rateDate = FXC.FALLBACK.date;
  let targetCurrency = 'CNY';
  let lastUsedCurrency = 'USD';
  let autoEnabled = false;

  let selCard = null;
  let activeCardUpdater = null;
  let selectionTimer = null;

  function clearSelectionTimer() {
    if (selectionTimer !== null) {
      clearTimeout(selectionTimer);
      selectionTimer = null;
    }
  }

  function stopEventPropagation(e) {
    e.stopPropagation();
  }

  // 页面环境缓存（DIAG-11 + v1.4.1 语言与同页 ¥ 一致性画像）
  const pageEnv = {
    host: (typeof location !== 'undefined' ? location.hostname : '').toLowerCase(),
    docLang: '',
    pageCurrency: null,
    pageHasKana: false,
    pageHasChinese: false,
    pageYenHint: null,
    isJaHost: false,
    isCnHost: false
  };

  function refreshPageYenProfile(rootEl) {
    const prevHint = pageEnv.pageYenHint;
    pageEnv.docLang = (document.documentElement && document.documentElement.lang || '').toLowerCase();
    if (!pageEnv.pageCurrency) {
      pageEnv.pageCurrency = FXP.extractPageCurrencyHint(document);
    }
    const hasBodyText = Boolean(document.body && (document.body.textContent || '').trim());
    const sampleRoot = hasBodyText ? document : (rootEl || document);
    const profile = FXP.samplePageYenProfile(sampleRoot, pageEnv);
    pageEnv.pageHasKana = profile.pageHasKana;
    pageEnv.pageHasChinese = profile.pageHasChinese;
    pageEnv.pageYenHint = profile.pageYenHint;
    return { prevHint, nextHint: pageEnv.pageYenHint };
  }

  function refreshPageEnv(rootEl) {
    pageEnv.host = (typeof location !== 'undefined' ? location.hostname : '').toLowerCase();
    pageEnv.docLang = (document.documentElement && document.documentElement.lang || '').toLowerCase();
    pageEnv.isJaHost = FXP.isJapaneseHost(pageEnv.host);
    pageEnv.isCnHost = FXP.isChineseHost(pageEnv.host);
    pageEnv.pageCurrency = FXP.extractPageCurrencyHint(document);
    refreshPageYenProfile(rootEl);
  }

  // 扩展自身移除节点打标，用于区分宿主框架（idom/React/Vue）外部擦除（v1.4.1）
  function removeExtensionNode(el) {
    if (!el) return;
    if (el.nodeType === 1 && el.dataset) {
      el.dataset.fxSelfRemoved = '1';
    }
    if (typeof el.remove === 'function') {
      el.remove();
    } else if (el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  // ---------- 存储同步 ----------
  function syncToPopup(value, code) {
    if (!Number.isFinite(value) || value < 0) return;
    if (!FXC.isValidCurrency(code)) return;
    lastUsedCurrency = code;
    FXS.safeStorageSet({
      [FXS.KEYS.LAST]: {
        amount: value,
        currency: code,
        timestamp: Date.now(),
        source: 'selection',
        syncConsumed: false
      }
    });
  }

  // ---------- 动态存活徽章配额与视口优先队列（DIAG-01） ----------
  let viewportObserver = null;
  const deferredElements = new Set();

  function getActiveBadgeCount() {
    return document.querySelectorAll('.fx-badge').length;
  }

  function isElementNearViewport(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return true;
    try {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      return r.bottom >= -200 && r.top <= vh + 400;
    } catch (e) {
      return true;
    }
  }

  function ensureViewportObserver() {
    if (viewportObserver || typeof IntersectionObserver !== 'function') return;
    viewportObserver = new IntersectionObserver((entries) => {
      if (!autoEnabled) return;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        deferredElements.delete(el);
        viewportObserver.unobserve(el);
        if (document.body && document.body.contains(el) && getActiveBadgeCount() < MAX_BADGES) {
          scanSubtree(el);
        }
      }
    }, { rootMargin: '250px 0px' });
  }

  function deferScanForViewport(el) {
    if (!el || el.nodeType !== 1 || deferredElements.has(el)) return;
    ensureViewportObserver();
    if (!viewportObserver) return;
    deferredElements.add(el);
    viewportObserver.observe(el);
  }

  function clearDeferredQueue() {
    if (viewportObserver) {
      viewportObserver.disconnect();
    }
    deferredElements.clear();
  }

  // ---------- 徽章构建与原地更新（DIAG-02 + DIAG-12 + UX §6） ----------
  function populateBadgeContent(badge, info) {
    const tgtCur = FXC.findCurrency(targetCurrency);
    const converted = FXC.convertAmount(rates, info.value, info.code, targetCurrency);
    const formattedVal = FXC.fmtAmount(converted, { code: tgtCur.code });

    badge.textContent = '';

    const approx = document.createElement('span');
    approx.className = 'fx-badge-approx';
    approx.textContent = '≈';

    const sym = document.createElement('span');
    sym.className = 'fx-badge-sym';
    sym.textContent = tgtCur.symbol;

    const flag = FXC.createFlagEl(document, tgtCur.code);

    const val = document.createElement('span');
    val.className = 'fx-badge-val';
    val.textContent = formattedVal;

    badge.appendChild(approx);
    badge.appendChild(sym);
    badge.appendChild(flag);
    badge.appendChild(val);

    badge.dataset.fxValue = String(info.value);
    badge.dataset.fxCode = info.code;
    badge.dataset.fxRaw = info.raw;
    badge.dataset.fxAmbiguousYen = info.isAmbiguousYen ? '1' : '0';
    badge.title = `原价 ${info.raw} (${FXC.nameOf(info.code)} ${info.code}) ≈ ${tgtCur.symbol} ${formattedVal} (${tgtCur.name}) · 点击展开换算并同步弹窗`;
  }

  function createBadge(info) {
    const badge = document.createElement('span');
    badge.className = 'fx-badge';
    badge.setAttribute('data-fx-ui', '1');
    populateBadgeContent(badge, info);

    // v1.4.2：阻断指针事件向宿主容器（如 Google One jsaction / <button> / <a>）冒泡穿透
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((evt) => {
      badge.addEventListener(evt, stopEventPropagation);
    });

    badge.addEventListener('click', (e) => {
      // DIAG-12：防 <a> 内点击微标误跳商品链接
      e.preventDefault();
      e.stopPropagation();
      const currentInfo = {
        value: Number(badge.dataset.fxValue),
        code: badge.dataset.fxCode,
        raw: badge.dataset.fxRaw,
        isAmbiguousYen: badge.dataset.fxAmbiguousYen === '1'
      };
      if (!Number.isFinite(currentInfo.value) || currentInfo.value <= 0) return;
      syncToPopup(currentInfo.value, currentInfo.code);
      showDirectCard(badge.getBoundingClientRect(), currentInfo, currentInfo.raw, 'badge');
    });

    return badge;
  }

  // ---------- 节点跳过判定（DIAG-04） ----------
  function isInsideExtensionUI(node) {
    let cur = node;
    while (cur && cur.nodeType) {
      if (cur.nodeType === 1) {
        if (cur.hasAttribute && cur.hasAttribute('data-fx-ui')) return true;
        if (cur.classList && (cur.classList.contains('fx-badge') || cur.classList.contains('fx-card'))) return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  function isSkippableElement(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = (el.tagName || '').toUpperCase();
    if (SKIP_TAGS.has(tag)) return true;
    if (el.isContentEditable) return true;
    if (isInsideExtensionUI(el)) return true;
    // DIAG-04：仅跳过表单提交/重置按钮，放开 Apple/SaaS 规格选择按钮内的价格识别
    if (tag === 'BUTTON') {
      const btnType = (el.getAttribute('type') || '').toLowerCase();
      if (btnType === 'submit' || btnType === 'reset') return true;
    }
    if (FXP.isVisuallyHiddenElement(el) || FXP.isA11yScreenReaderTwin(el)) return true;
    return false;
  }

  function hasSkippableSelfOrAncestor(el, skipCache) {
    let cur = el;
    const trail = [];
    let skipped = false;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (skipCache && skipCache.has(cur)) {
        skipped = skipCache.get(cur);
        break;
      }
      trail.push(cur);
      if (isSkippableElement(cur)) {
        skipped = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (skipCache) {
      for (let i = 0; i < trail.length; i++) {
        skipCache.set(trail[i], skipped);
      }
    }
    return skipped;
  }

  function isSkippableTextNode(textNode) {
    if (!textNode || textNode.nodeType !== 3) return true;
    return hasSkippableSelfOrAncestor(textNode.parentElement, null);
  }

  function getDirectContainerBadge(el) {
    if (!el || !el.children) return null;
    for (let i = el.children.length - 1; i >= 0; i--) {
      const child = el.children[i];
      if (child.classList && child.classList.contains('fx-badge') && child.dataset.fxContainerBadge === '1') {
        return child;
      }
    }
    return null;
  }

  // ---------- 自底向上结构化容器扫描 + 动态 SKU 改价指纹更新（DIAG-02/04/05/06） ----------
  function markAncestorsClaimed(el, claimedSet, stopRoot) {
    let p = el.parentElement;
    while (p && p !== stopRoot && p !== document.body) {
      claimedSet.add(p);
      p = p.parentElement;
    }
  }

  function scanStructuredContainers(rootEl, budgetState) {
    if (!rootEl || rootEl.nodeType !== 1) return;
    const skipCache = new WeakMap();
    if (hasSkippableSelfOrAncestor(rootEl, skipCache)) return;

    const candidates = [];
    if (rootEl.matches && rootEl.matches(CONTAINER_SELECTOR)) {
      candidates.push(rootEl);
    }
    const found = rootEl.querySelectorAll ? rootEl.querySelectorAll(CONTAINER_SELECTOR) : [];
    for (let i = 0; i < found.length; i++) {
      candidates.push(found[i]);
    }

    const claimed = new WeakSet();

    // DIAG-06：逆序自底向上遍历，确保最内层最小闭合价格容器优先命中
    for (let i = candidates.length - 1; i >= 0; i--) {
      const el = candidates[i];
      if (claimed.has(el)) continue;
      if (hasSkippableSelfOrAncestor(el, skipCache)) continue;

      const existingBadge = getDirectContainerBadge(el);

      // 若子元素已经挂了徽章且不是本容器自己的直接徽章，说明内层已处理
      const nestedBadge = el.querySelector ? el.querySelector('.fx-badge') : null;
      if (nestedBadge && nestedBadge !== existingBadge) {
        markAncestorsClaimed(el, claimed, rootEl);
        continue;
      }

      // 优先提取结构化价格（跳过 .a-offscreen / <del>，自动合成 <sup> 小数）
      const extracted = FXP.extractStructuredPrice(el, pageEnv);

      if (!extracted) {
        // 若此前挂过徽章但价格被动态删空/改成非价格，及时清理旧徽章
        if (existingBadge) {
          removeExtensionNode(existingBadge);
          delete el.dataset.fxRaw;
          budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
        }
        continue;
      }

      const info = extracted.info;
      const fingerprint = `${extracted.text}|${info.code}|${info.value}`;

      // 目标币种相同则移除已有徽章并跳过（不占配额）
      if (info.code === targetCurrency) {
        if (existingBadge) {
          removeExtensionNode(existingBadge);
          budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
        }
        el.dataset.fxRaw = fingerprint;
        markAncestorsClaimed(el, claimed, rootEl);
        continue;
      }

      // DIAG-02：若容器已处理过，比对指纹；指纹变化则原地更新微标（适配 SKU 动态改价）
      if (existingBadge) {
        if (el.dataset.fxRaw !== fingerprint) {
          populateBadgeContent(existingBadge, info);
          el.dataset.fxRaw = fingerprint;
        }
        markAncestorsClaimed(el, claimed, rootEl);
        continue;
      }

      // DIAG-01：触达配额时仅在视口附近继续检查，视口外压入延迟观察队列
      if (budgetState.activeCount >= MAX_BADGES) {
        if (!isElementNearViewport(el)) {
          deferScanForViewport(el);
        }
        continue;
      }

      // 视口优先：若当前已挂载接近配额上限且节点在视口外，交由 IntersectionObserver 延迟挂载
      if (budgetState.activeCount >= Math.floor(MAX_BADGES * 0.85) && !isElementNearViewport(el)) {
        deferScanForViewport(el);
        continue;
      }

      const badge = createBadge(info);
      badge.dataset.fxContainerBadge = '1';
      el.dataset.fxRaw = fingerprint;
      el.appendChild(badge);
      budgetState.activeCount++;
      markAncestorsClaimed(el, claimed, rootEl);
    }
  }

  // ---------- 自由段落文本节点补充扫描（无 .fx-price 拆壳，保护 React/Vue VDOM） ----------
  function scanFreeTextNodes(rootEl, budgetState) {
    if (!rootEl || !document.createTreeWalker) return;

    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      if (isSkippableTextNode(node)) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      // 已被容器级徽章覆盖的节点跳过
      if (parent.dataset && parent.dataset.fxRaw) continue;
      if (parent.closest && parent.closest('[data-fx-raw]')) continue;
      // 已紧跟 inline 徽章的文本节点检查是否变化
      const nextSib = node.nextSibling;
      if (nextSib && nextSib.nodeType === 1 && nextSib.classList && nextSib.classList.contains('fx-badge')) {
        if (nextSib.dataset.fxAnchorText === node.nodeValue) continue;
        // 文本已改变，移除旧微标以便重新解析
        removeExtensionNode(nextSib);
        budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
      }
      textNodes.push(node);
    }

    for (let i = 0; i < textNodes.length; i++) {
      if (budgetState.activeCount >= MAX_BADGES) break;
      const tn = textNodes[i];
      if (!tn.parentNode) continue;

      const text = tn.nodeValue;
      const contextStr = tn.parentElement ? FXP.extractCleanText(tn.parentElement, 120) : text;
      const matches = FXP.findPriceMatches(text, contextStr, pageEnv).filter((m) => m.code !== targetCurrency);
      if (matches.length === 0) continue;

      if (budgetState.activeCount >= Math.floor(MAX_BADGES * 0.85) && tn.parentElement && !isElementNearViewport(tn.parentElement)) {
        deferScanForViewport(tn.parentElement);
        continue;
      }

      // 逆序拆分文本节点并在价格末尾插入 .fx-badge（不包裹原文本，最大限度兼容 VDOM）
      let currentNode = tn;
      for (let j = matches.length - 1; j >= 0; j--) {
        if (budgetState.activeCount >= MAX_BADGES) break;
        const m = matches[j];
        try {
          if (m.end < currentNode.nodeValue.length) {
            currentNode.splitText(m.end);
          }
          const badge = createBadge(m);
          badge.dataset.fxInlineBadge = '1';
          badge.dataset.fxAnchorText = currentNode.nodeValue;
          currentNode.parentNode.insertBefore(badge, currentNode.nextSibling);
          budgetState.activeCount++;
        } catch (e) {
          // 忽略拆分异常
        }
      }
    }
  }

  function scanSubtree(rootEl, skipProfileRefresh) {
    if (!autoEnabled || !rootEl) return;
    if (rootEl.nodeType === 3) {
      rootEl = rootEl.parentElement;
    }
    if (!rootEl || rootEl.nodeType !== 1 || !document.contains(rootEl)) return;
    if (isInsideExtensionUI(rootEl)) return;

    if (!skipProfileRefresh) {
      refreshPageYenProfile(rootEl);
    }

    const budgetState = { activeCount: getActiveBadgeCount() };
    // 先扫结构化复合容器（解决 Amazon .a-price / <sup> 小数 / SKU 容器），再补扫段落自由文本
    scanStructuredContainers(rootEl, budgetState);
    if (budgetState.activeCount < MAX_BADGES) {
      scanFreeTextNodes(rootEl, budgetState);
    }
  }

  function clearBadges() {
    clearDeferredQueue();
    const badges = document.querySelectorAll('.fx-badge');
    for (let i = 0; i < badges.length; i++) {
      removeExtensionNode(badges[i]);
    }
    const hosts = document.querySelectorAll('[data-fx-raw]');
    for (let i = 0; i < hosts.length; i++) {
      delete hosts[i].dataset.fxRaw;
    }
  }

  function refreshBadges() {
    const badges = document.querySelectorAll('.fx-badge');
    for (let i = 0; i < badges.length; i++) {
      const badge = badges[i];
      const val = Number(badge.dataset.fxValue);
      const code = badge.dataset.fxCode;
      if (!Number.isFinite(val) || !code) continue;
      if (code === targetCurrency) {
        removeExtensionNode(badge);
        continue;
      }
      populateBadgeContent(badge, {
        value: val,
        code,
        raw: badge.dataset.fxRaw || '',
        isAmbiguousYen: badge.dataset.fxAmbiguousYen === '1'
      });
    }
  }

  // ---------- MutationObserver 增量子树尾触发防抖与外部擦除自愈（DIAG-03 + v1.4.1） ----------
  const dirtyRoots = new Set();
  let dirtyTimer = null;

  const EXTERNAL_REMOVE_WINDOW_MS = 4000;
  const EXTERNAL_REMOVE_MAX_RETRIES = 4;
  const externalRemoveHistory = new WeakMap();

  function allowExternalRemovalRescan(hostEl) {
    if (!hostEl || hostEl.nodeType !== 1) return false;
    const now = Date.now();
    let timestamps = externalRemoveHistory.get(hostEl);
    if (!timestamps) {
      timestamps = [];
      externalRemoveHistory.set(hostEl, timestamps);
    }
    while (timestamps.length > 0 && now - timestamps[0] > EXTERNAL_REMOVE_WINDOW_MS) {
      timestamps.shift();
    }
    if (timestamps.length >= EXTERNAL_REMOVE_MAX_RETRIES) {
      return false;
    }
    timestamps.push(now);
    return true;
  }

  function isExternalRemovedBadgeNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.classList && node.classList.contains('fx-badge')) {
      return !(node.dataset && node.dataset.fxSelfRemoved === '1');
    }
    if (node.querySelector) {
      return Boolean(node.querySelector('.fx-badge:not([data-fx-self-removed="1"])'));
    }
    return false;
  }

  function hasExternalRemovedBadge(mutation) {
    if (!mutation || mutation.type !== 'childList' || !mutation.removedNodes) return false;
    for (let i = 0; i < mutation.removedNodes.length; i++) {
      if (isExternalRemovedBadgeNode(mutation.removedNodes[i])) return true;
    }
    return false;
  }

  function isMutationPurelyExtensionUI(mutation) {
    if (isInsideExtensionUI(mutation.target)) return true;
    if (mutation.type === 'attributes') return false;
    if (mutation.type === 'childList') {
      const added = mutation.addedNodes;
      const removed = mutation.removedNodes;
      if (added.length === 0 && removed.length === 0) return true;
      let allOurs = true;
      for (let i = 0; i < added.length; i++) {
        if (!isInsideExtensionUI(added[i])) { allOurs = false; break; }
      }
      if (allOurs) {
        for (let i = 0; i < removed.length; i++) {
          const rn = removed[i];
          if (!isInsideExtensionUI(rn)) { allOurs = false; break; }
          // 若被移除的是扩展微标但未打 fxSelfRemoved 标记，说明被宿主框架（idom/React/Vue）外部擦除，不可吞掉
          if (isExternalRemovedBadgeNode(rn)) { allOurs = false; break; }
        }
      }
      if (allOurs) return true;
    }
    return false;
  }

  function flushDirtyScans() {
    dirtyTimer = null;
    if (!autoEnabled || dirtyRoots.size === 0) {
      dirtyRoots.clear();
      return;
    }

    const roots = Array.from(dirtyRoots).filter((el) => el && document.contains(el));
    dirtyRoots.clear();
    if (roots.length === 0) return;

    // 去重：若某节点已被其他脏祖先包含则跳过重复扫描
    const minimalRoots = roots.filter((el) => {
      return !roots.some((other) => other !== el && other.contains(el));
    });

    const { prevHint, nextHint } = refreshPageYenProfile(minimalRoots[0]);
    if (prevHint !== nextHint && nextHint && document.body) {
      scanSubtree(document.body, true);
      return;
    }

    for (let i = 0; i < minimalRoots.length; i++) {
      scanSubtree(minimalRoots[i], true);
    }
  }

  function scheduleDirtyScan(node) {
    if (!autoEnabled || !node) return;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || isInsideExtensionUI(el)) return;
    // 若改动发生在已有 data-fx-raw 容器内，向上回溯到该容器根以便比对 SKU 新旧指纹
    const trackedHost = el.closest ? el.closest('[data-fx-raw]') : null;
    dirtyRoots.add(trackedHost || el);

    if (dirtyTimer !== null) clearTimeout(dirtyTimer);
    dirtyTimer = setTimeout(flushDirtyScans, 150);
  }

  const observer = new MutationObserver((mutations) => {
    if (!autoEnabled) return;
    const externalRemovalBatch = new Set();
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (isMutationPurelyExtensionUI(m)) continue;

      if (m.type === 'characterData') {
        scheduleDirtyScan(m.target);
      } else if (m.type === 'attributes') {
        if (m.target && m.target.nodeType === 1 && !isSkippableElement(m.target)) {
          scheduleDirtyScan(m.target);
        }
      } else if (m.type === 'childList') {
        let hasHostAdded = false;
        let hasElementAdded = false;
        if (m.addedNodes && m.addedNodes.length > 0) {
          for (let j = 0; j < m.addedNodes.length; j++) {
            const added = m.addedNodes[j];
            if (isInsideExtensionUI(added)) continue;
            hasHostAdded = true;
            if (added.nodeType === 1) {
              scheduleDirtyScan(added);
              hasElementAdded = true;
            }
          }
          if (hasHostAdded && !hasElementAdded) scheduleDirtyScan(m.target);
        }

        if (!hasHostAdded) {
          if (hasExternalRemovedBadge(m)) {
            const targetEl = m.target && m.target.nodeType === 1 ? m.target : (m.target && m.target.parentElement);
            if (targetEl && !externalRemovalBatch.has(targetEl)) {
              externalRemovalBatch.add(targetEl);
              if (allowExternalRemovalRescan(targetEl)) {
                scheduleDirtyScan(targetEl);
              }
            }
          } else {
            scheduleDirtyScan(m.target);
          }
        }
      }
    }
  });

  function startObserver() {
    if (!document.body) return;
    observer.disconnect();
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
    });
  }

  function stopObserver() {
    observer.disconnect();
    dirtyRoots.clear();
    if (dirtyTimer !== null) {
      clearTimeout(dirtyTimer);
      dirtyTimer = null;
    }
  }

  // ---------- 划选即时卡片（明皮强隔离 + 零 innerHTML + 实时同步） ----------
  function hideSelUI() {
    clearSelectionTimer();
    if (selCard) {
      removeExtensionNode(selCard);
      selCard = null;
    }
    activeCardUpdater = null;
  }

  function clampPos(x, y, w, h) {
    return {
      x: Math.max(8, Math.min(x, window.innerWidth - w - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - h - 8))
    };
  }

  function handleSelection() {
    const sel = window.getSelection();
    const isBadgeCardOpen = Boolean(selCard && selCard.dataset.fxSource === 'badge');
    if (!sel || sel.isCollapsed) {
      if (isBadgeCardOpen) return;
      hideSelUI();
      return;
    }

    if (selCard && (isInsideExtensionUI(sel.anchorNode) || isInsideExtensionUI(sel.focusNode))) return;

    const text = sel.toString().trim();
    if (!text || text.length > 80) {
      if (isBadgeCardOpen) return;
      hideSelUI();
      return;
    }

    let contextStr = text;
    try {
      const container = sel.getRangeAt(0).commonAncestorContainer;
      const parentEl = container.nodeType === 3 ? container.parentElement : container;
      if (parentEl) contextStr = FXP.extractCleanText(parentEl, 120);
    } catch (e) {}

    let info = FXP.parseSinglePrice(text, contextStr, pageEnv);

    // 纯数字手动兜底模式
    if (!info) {
      const pureVal = FXP.parsePureNumber(text, lastUsedCurrency);
      if (pureVal !== null) {
        const defaultCode = FXC.isValidCurrency(lastUsedCurrency) ? lastUsedCurrency : 'USD';
        info = {
          raw: text,
          code: defaultCode,
          value: pureVal,
          isAmbiguousYen: false,
          isManual: true
        };
      }
    }

    if (!info) {
      if (isBadgeCardOpen) return;
      hideSelUI();
      return;
    }

    if (selCard && selCard.dataset.fxSource === 'selection' && selCard.dataset.fxText === text) return;

    let rect;
    try {
      rect = sel.getRangeAt(0).getBoundingClientRect();
    } catch (e) {
      if (!isBadgeCardOpen) hideSelUI();
      return;
    }
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      if (!isBadgeCardOpen) hideSelUI();
      return;
    }

    syncToPopup(info.value, info.code);
    showDirectCard(rect, info, text, 'selection');
  }

  function showDirectCard(rect, info, selText, source = 'selection') {
    clearSelectionTimer();
    hideSelUI();

    const cardSource = source === 'badge' ? 'badge' : 'selection';
    let activeCode = FXC.isValidCurrency(info.code) ? info.code : 'USD';

    const card = document.createElement('div');
    card.className = 'fx-card';
    card.setAttribute('data-fx-ui', '1');
    card.dataset.fxText = selText;
    card.dataset.fxSource = cardSource;

    // v1.4.2：浮卡根节点冒泡隔离（仅 stopPropagation，严禁 preventDefault 以保障原生 <select> 与内部按钮）
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((evt) => {
      card.addEventListener(evt, stopEventPropagation);
    });

    // 1. Header（安全 DOM API，彻底禁止 innerHTML）
    const header = document.createElement('div');
    header.className = 'fx-card-header';

    const origBox = document.createElement('div');
    origBox.className = 'fx-card-orig';

    const srcSymEl = document.createElement('span');
    srcSymEl.className = 'fx-card-src-sym';

    const srcFlagWrap = document.createElement('span');
    srcFlagWrap.style.display = 'inline-flex';

    const rawTextEl = document.createElement('span');
    rawTextEl.className = 'fx-card-raw';
    rawTextEl.textContent = info.raw;

    const syncTag = document.createElement('span');
    syncTag.className = 'fx-sync-tag';
    syncTag.textContent = '已同步';

    origBox.appendChild(srcSymEl);
    origBox.appendChild(srcFlagWrap);
    origBox.appendChild(rawTextEl);
    origBox.appendChild(syncTag);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fx-card-close';
    closeBtn.textContent = '✕';
    closeBtn.title = '关闭';
    closeBtn.setAttribute('aria-label', '关闭换算卡片');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideSelUI();
    });

    header.appendChild(origBox);
    header.appendChild(closeBtn);

    // 2. 币种切换栏（¥ 歧义 2 列等宽 Grid + 全量 35 币种 <select>）
    const switchRow = document.createElement('div');
    switchRow.className = 'fx-cur-switcher-row';

    let cnyBtn = null;
    let jpyBtn = null;
    if (info.isAmbiguousYen || info.isManual || activeCode === 'CNY' || activeCode === 'JPY') {
      const yenGrid = document.createElement('div');
      yenGrid.className = 'fx-yen-grid';

      const makeYenBtn = (code, label) => {
        const cur = FXC.findCurrency(code);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fx-cur-switch-btn';
        const symSpan = document.createElement('span');
        symSpan.className = 'fx-cur-switch-sym';
        symSpan.textContent = cur.symbol;
        const flagEl = FXC.createFlagEl(document, code);
        const txtSpan = document.createElement('span');
        txtSpan.textContent = label;
        btn.appendChild(symSpan);
        btn.appendChild(flagEl);
        btn.appendChild(txtSpan);
        btn.addEventListener('click', () => updateActiveCurrency(code));
        return btn;
      };

      cnyBtn = makeYenBtn('CNY', '人民币');
      jpyBtn = makeYenBtn('JPY', '日元');
      yenGrid.appendChild(cnyBtn);
      yenGrid.appendChild(jpyBtn);
      switchRow.appendChild(yenGrid);
    }

    const curSelect = document.createElement('select');
    curSelect.className = 'fx-cur-select';
    curSelect.setAttribute('aria-label', '选择源币种');
    const sourceGroups = FXC.getGroupedCurrencies('source');
    for (let g = 0; g < sourceGroups.length; g++) {
      const grp = sourceGroups[g];
      const optgroup = document.createElement('optgroup');
      optgroup.label = grp.label;
      for (let i = 0; i < grp.items.length; i++) {
        const c = grp.items[i];
        const opt = document.createElement('option');
        opt.value = c.code;
        opt.textContent = FXC.formatCurrencyOption(c.code);
        if (c.code === activeCode) opt.selected = true;
        optgroup.appendChild(opt);
      }
      curSelect.appendChild(optgroup);
    }
    curSelect.addEventListener('change', (e) => {
      updateActiveCurrency(e.target.value);
    });
    switchRow.appendChild(curSelect);

    // 3. 结果主盒
    const mainBox = document.createElement('div');
    mainBox.className = 'fx-card-main-box';

    const mainRow = document.createElement('div');
    mainRow.className = 'fx-card-main-row';

    const tgtSymEl = document.createElement('span');
    tgtSymEl.className = 'fx-card-tgt-sym';

    const tgtFlagWrap = document.createElement('span');
    tgtFlagWrap.style.display = 'inline-flex';

    const mainValEl = document.createElement('span');
    mainValEl.className = 'fx-card-main-val';

    mainRow.appendChild(tgtSymEl);
    mainRow.appendChild(tgtFlagWrap);
    mainRow.appendChild(mainValEl);

    const subEl = document.createElement('div');
    subEl.className = 'fx-card-sub';

    mainBox.appendChild(mainRow);
    mainBox.appendChild(subEl);

    // 4. 底部操作栏
    const actions = document.createElement('div');
    actions.className = 'fx-card-actions';

    const hint = document.createElement('span');
    hint.className = 'fx-card-hint';
    hint.textContent = '已同步至弹窗 · 打开即缓存';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'fx-copy-btn';
    copyBtn.textContent = '复制金额';

    actions.appendChild(hint);
    actions.appendChild(copyBtn);

    card.appendChild(header);
    card.appendChild(switchRow);
    card.appendChild(mainBox);
    card.appendChild(actions);

    let copyTimer = null;

    function renderCardView() {
      const srcCur = FXC.findCurrency(activeCode);
      const tgtCur = FXC.findCurrency(targetCurrency);

      srcSymEl.textContent = srcCur.symbol;
      srcFlagWrap.textContent = '';
      srcFlagWrap.appendChild(FXC.createFlagEl(document, srcCur.code));

      tgtSymEl.textContent = tgtCur.symbol;
      tgtFlagWrap.textContent = '';
      tgtFlagWrap.appendChild(FXC.createFlagEl(document, tgtCur.code));

      const isSame = activeCode === targetCurrency;
      const converted = isSame ? info.value : FXC.convertAmount(rates, info.value, activeCode, targetCurrency);
      const formattedVal = FXC.fmtAmount(converted, { code: tgtCur.code });

      mainValEl.textContent = formattedVal;

      if (isSame) {
        subEl.textContent = `源与目标币种相同（1:1） · ${rateDate}`;
      } else {
        const unitRate = FXC.getExchangeRate(rates, activeCode, targetCurrency);
        subEl.textContent = `1 ${activeCode} ≈ ${FXC.fmtRate(unitRate, { code: targetCurrency })} ${targetCurrency} (${tgtCur.name}) · ${rateDate}`;
      }

      if (cnyBtn) cnyBtn.classList.toggle('active', activeCode === 'CNY');
      if (jpyBtn) jpyBtn.classList.toggle('active', activeCode === 'JPY');
      curSelect.value = activeCode;

      copyBtn.onclick = () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          // §2.5 所见即所得：仅将 NBSP(U+00A0) 规范化为 ASCII 空格(U+0020)
          navigator.clipboard.writeText(formattedVal.replace(/\u00A0/g, ' ')).then(() => {
            copyBtn.textContent = '✓ 已复制';
            copyBtn.classList.add('copied');
            if (copyTimer) clearTimeout(copyTimer);
            copyTimer = setTimeout(() => {
              copyBtn.textContent = '复制金额';
              copyBtn.classList.remove('copied');
              copyTimer = null;
            }, 1500);
          }).catch(() => {});
        }
      };
    }

    function updateActiveCurrency(newCode) {
      if (!FXC.isValidCurrency(newCode)) return;
      activeCode = newCode;
      syncToPopup(info.value, activeCode);
      renderCardView();
    }

    renderCardView();
    activeCardUpdater = renderCardView;

    const cardW = 288;
    const cardH = (cnyBtn ? 204 : 172);
    let top = rect.bottom + 8;
    if (top + cardH > window.innerHeight) {
      top = Math.max(8, rect.top - cardH - 8);
    }
    const pos = clampPos(rect.left, top, cardW, cardH);
    card.style.left = `${pos.x}px`;
    card.style.top = `${pos.y}px`;

    document.body.appendChild(card);
    selCard = card;
  }

  document.addEventListener('mouseup', (e) => {
    if (isInsideExtensionUI(e.target)) return;
    clearSelectionTimer();
    selectionTimer = setTimeout(() => {
      selectionTimer = null;
      handleSelection();
    }, 50);
  });

  function handleOutsidePointerDown(e) {
    if (!selCard) return;
    if (isInsideExtensionUI(e.target)) return;
    hideSelUI();
  }
  document.addEventListener('pointerdown', handleOutsidePointerDown, { capture: true });
  document.addEventListener('mousedown', handleOutsidePointerDown, { capture: true });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideSelUI();
  });

  // ---------- 初始化与跨端存储监听 ----------
  async function init() {
    refreshPageEnv();

    const stored = await FXS.safeStorageGet([
      FXS.KEYS.CACHE,
      FXS.KEYS.LAST,
      FXS.KEYS.PAGE_AUTO,
      FXS.KEYS.TARGET
    ]);

    const cache = stored[FXS.KEYS.CACHE];
    if (FXS.isCacheUsable(cache)) {
      rates = Object.assign({}, FXC.FALLBACK.rates, cache.rates, { USD: 1.0 });
      rateDate = cache.date || FXC.FALLBACK.date;
    }

    // DIAG-12：若跨自然日或尚无今日缓存，通知 Service Worker 懒触发单飞更新
    if (!FXS.isCacheValidForToday(cache)) {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: 'FX_ENSURE_DAILY', trigger: 'content-init' }, () => {
            void chrome.runtime.lastError;
          });
        }
      } catch (e) {}
    }

    if (FXC.isValidCurrency(stored[FXS.KEYS.TARGET])) {
      targetCurrency = stored[FXS.KEYS.TARGET];
    }
    if (stored[FXS.KEYS.LAST] && FXC.isValidCurrency(stored[FXS.KEYS.LAST].currency)) {
      lastUsedCurrency = stored[FXS.KEYS.LAST].currency;
    }
    autoEnabled = stored[FXS.KEYS.PAGE_AUTO] === true;

    // DIAG-03：仅在 autoEnabled === true 时才扫描并开启 MutationObserver
    if (autoEnabled && document.body) {
      scanSubtree(document.body);
      startObserver();
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;

        if (changes[FXS.KEYS.CACHE] && changes[FXS.KEYS.CACHE].newValue) {
          const c = changes[FXS.KEYS.CACHE].newValue;
          if (FXS.isCacheUsable(c)) {
            rates = Object.assign({}, FXC.FALLBACK.rates, c.rates, { USD: 1.0 });
            rateDate = c.date || rateDate;
            if (autoEnabled) refreshBadges();
            // DIAG-12：实时重绘已打开的划选浮层
            if (activeCardUpdater) activeCardUpdater();
          }
        }

        if (changes[FXS.KEYS.TARGET] && FXC.isValidCurrency(changes[FXS.KEYS.TARGET].newValue)) {
          targetCurrency = changes[FXS.KEYS.TARGET].newValue;
          if (autoEnabled) {
            clearBadges();
            if (document.body) scanSubtree(document.body);
          }
          if (activeCardUpdater) activeCardUpdater();
        }

        if (changes[FXS.KEYS.LAST] && changes[FXS.KEYS.LAST].newValue) {
          const code = changes[FXS.KEYS.LAST].newValue.currency;
          if (FXC.isValidCurrency(code)) {
            lastUsedCurrency = code;
          }
        }

        if (changes[FXS.KEYS.PAGE_AUTO] !== undefined) {
          const on = changes[FXS.KEYS.PAGE_AUTO].newValue === true;
          if (on && !autoEnabled) {
            autoEnabled = true;
            refreshPageEnv();
            if (document.body) {
              scanSubtree(document.body);
              startObserver();
            }
          } else if (!on && autoEnabled) {
            autoEnabled = false;
            stopObserver();
            clearBadges();
          }
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
