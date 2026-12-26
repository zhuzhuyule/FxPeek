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
  let disabledHosts = [];
  let pageEnvReady = false;
  let latestCache = null;

  const knownShadowRoots = new Set();
  const afterHostBadges = new WeakMap();
  const afterBadgeHosts = new WeakMap();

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

  // 页面环境缓存（DIAG-11 + v1.4.1 语言与同页 ¥ 一致性画像 + v1.8.0 惰性采样）
  const pageEnv = {
    host: FXS.normalizeHostname(typeof location !== 'undefined' ? location.hostname : ''),
    docLang: '',
    pageCurrency: null,
    pageHasKana: false,
    pageHasChinese: false,
    pageYenHint: null,
    isJaHost: false,
    isCnHost: false
  };

  function isCurrentHostDisabled() {
    return Boolean(pageEnv.host && FXS.isHostDisabled(pageEnv.host, disabledHosts));
  }

  function isAutoActiveOnThisPage() {
    return autoEnabled && !isCurrentHostDisabled();
  }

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
    pageEnv.host = FXS.normalizeHostname(typeof location !== 'undefined' ? location.hostname : '');
    pageEnv.docLang = (document.documentElement && document.documentElement.lang || '').toLowerCase();
    pageEnv.isJaHost = FXP.isJapaneseHost(pageEnv.host);
    pageEnv.isCnHost = FXP.isChineseHost(pageEnv.host);
    pageEnv.pageCurrency = FXP.extractPageCurrencyHint(document);
    refreshPageYenProfile(rootEl);
    pageEnvReady = true;
  }

  function ensurePageEnv(rootEl) {
    if (!pageEnvReady) {
      refreshPageEnv(rootEl);
    }
  }

  function getRootNodeOf(node) {
    if (!node) return document;
    if (typeof node.getRootNode === 'function') {
      return node.getRootNode() || document;
    }
    return document;
  }

  function ensureShadowStyles(shadowRoot) {
    if (!shadowRoot || shadowRoot === document || !shadowRoot.appendChild) return;
    if (shadowRoot.querySelector && shadowRoot.querySelector('[data-fx-ui-style="1"]')) return;
    try {
      const cssUrl = (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function')
        ? chrome.runtime.getURL('content.css')
        : '';
      if (!cssUrl) return;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = cssUrl;
      link.setAttribute('data-fx-ui', '1');
      link.setAttribute('data-fx-ui-style', '1');
      shadowRoot.appendChild(link);
    } catch (e) {
      // 忽略受限 ShadowRoot 样式挂载失败
    }
  }

  function isNodeConnected(node) {
    if (!node) return false;
    if (typeof node.isConnected === 'boolean') return node.isConnected;
    return Boolean(document.contains && document.contains(node));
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
    let total = document.querySelectorAll('.fx-badge').length;
    if (knownShadowRoots.size > 0) {
      knownShadowRoots.forEach((sr) => {
        if (!sr || !isNodeConnected(sr.host)) {
          knownShadowRoots.delete(sr);
          return;
        }
        total += sr.querySelectorAll('.fx-badge').length;
      });
    }
    return total;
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
      if (!isAutoActiveOnThisPage()) return;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        deferredElements.delete(el);
        viewportObserver.unobserve(el);
        if (isNodeConnected(el) && getActiveBadgeCount() < MAX_BADGES) {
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

  // ---------- 徽章构建与原地更新（DIAG-02 + DIAG-12 + UX §6 + v1.8.0 窄容器紧凑模式） ----------
  function isCompactHostContext(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'BUTTON') return true;
    if (el.closest && el.closest('button')) return true;
    if (el.clientWidth > 0 && el.clientWidth < 140) return true;
    return false;
  }

  function populateBadgeContent(badge, info, opts) {
    const tgtCur = FXC.findCurrency(targetCurrency);
    const converted = FXC.convertAmount(rates, info.value, info.code, targetCurrency);
    const formattedVal = FXC.fmtAmount(converted, { code: tgtCur.code, adaptiveMicro: true });
    const compact = (opts && typeof opts.compact === 'boolean')
      ? opts.compact
      : badge.dataset.fxCompact === '1';

    badge.textContent = '';
    badge.classList.toggle('fx-badge--compact', compact);
    badge.dataset.fxCompact = compact ? '1' : '0';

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

  function createBadge(info, opts) {
    const badge = document.createElement('span');
    badge.className = 'fx-badge';
    badge.setAttribute('data-fx-ui', '1');
    populateBadgeContent(badge, info, opts);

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

  function isEventInsideExtensionUI(e) {
    if (!e) return false;
    if (typeof e.composedPath === 'function') {
      const path = e.composedPath();
      for (let i = 0; i < path.length; i++) {
        if (isInsideExtensionUI(path[i])) return true;
      }
    }
    return isInsideExtensionUI(e.target);
  }

  function isSkippableElement(el, styleCache) {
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
    if (FXP.isVisuallyHiddenElement(el, styleCache) || FXP.isA11yScreenReaderTwin(el, styleCache)) return true;
    return false;
  }

  function hasSkippableSelfOrAncestor(el, skipCache, styleCache) {
    let cur = el;
    const trail = [];
    let skipped = false;
    while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement) {
      if (skipCache && skipCache.has(cur)) {
        skipped = skipCache.get(cur);
        break;
      }
      trail.push(cur);
      if (isSkippableElement(cur, styleCache)) {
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

  function isSkippableTextNode(textNode, styleCache) {
    if (!textNode || textNode.nodeType !== 3) return true;
    return hasSkippableSelfOrAncestor(textNode.parentElement, null, styleCache);
  }

  function getDirectContainerBadge(el) {
    if (!el) return null;
    const afterBadge = afterHostBadges.get(el);
    if (afterBadge && isNodeConnected(afterBadge) && afterBadge.dataset && afterBadge.dataset.fxAfterHost === '1') {
      return afterBadge;
    }
    if (!el.children) return null;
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

  function shouldMountAfterHost(el, styleCache) {
    const cs = FXP.getCachedComputedStyle(el, styleCache);
    if (!cs) return false;
    const disp = String(cs.display || '');
    const isRigid = disp.includes('grid') || (disp.includes('flex') && String(cs.flexDirection || '').startsWith('column'));
    if (!isRigid) return false;
    const parent = el.parentElement;
    if (!parent || parent === document.body) return false;
    const pcs = FXP.getCachedComputedStyle(parent, styleCache);
    if (!pcs) return false;
    const pDisp = String(pcs.display || '');
    const pRigid = pDisp.includes('grid') || (pDisp.includes('flex') && String(pcs.flexDirection || '').startsWith('column'));
    return !pRigid && typeof el.insertAdjacentElement === 'function';
  }

  function ensureStylesForRoot(rootEl) {
    const root = getRootNodeOf(rootEl);
    if (root && root !== document && root.nodeType === 11) {
      knownShadowRoots.add(root);
      observeShadowRoot(root);
      ensureShadowStyles(root);
    }
  }

  function scanSplitChildPriceRuns(el, budgetState, styleCache) {
    if (!el || el.nodeType !== 1 || !el.childNodes || el.childNodes.length < 2 || el.childNodes.length > 24) return;
    if (!FXP.findSplitChildPriceRuns) return;
    const existingSplitBadges = [];
    for (let i = 0; i < el.children.length; i++) {
      const ch = el.children[i];
      if (ch.classList && ch.classList.contains('fx-badge') && ch.dataset.fxSplitBadge === '1') {
        existingSplitBadges.push(ch);
      }
    }
    const rawTxt = el.textContent || '';
    if (!/\d/.test(rawTxt)) {
      for (let i = 0; i < existingSplitBadges.length; i++) {
        removeExtensionNode(existingSplitBadges[i]);
        budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
      }
      return;
    }

    const runs = FXP.findSplitChildPriceRuns(el, pageEnv, styleCache);
    const keptBadges = new Set();

    for (let i = 0; i < runs.length; i++) {
      const run = runs[i];
      if (run.info.code === targetCurrency) continue;
      const nextSib = run.lastNode && run.lastNode.nextSibling;
      if (nextSib && nextSib.nodeType === 1 && nextSib.classList && nextSib.classList.contains('fx-badge') && nextSib.dataset.fxSplitBadge === '1') {
        if (nextSib.dataset.fxAnchorText !== run.text) {
          populateBadgeContent(nextSib, run.info, { compact: isCompactHostContext(el) });
          nextSib.dataset.fxAnchorText = run.text;
        }
        keptBadges.add(nextSib);
        continue;
      }

      if (budgetState.activeCount >= MAX_BADGES) {
        if (!isElementNearViewport(el)) deferScanForViewport(el);
        break;
      }
      if (budgetState.activeCount >= Math.floor(MAX_BADGES * 0.85) && !isElementNearViewport(el)) {
        deferScanForViewport(el);
        continue;
      }

      ensureStylesForRoot(el);
      const badge = createBadge(run.info, { compact: isCompactHostContext(el) });
      badge.dataset.fxSplitBadge = '1';
      badge.dataset.fxAnchorText = run.text;
      if (run.lastNode && run.lastNode.parentNode === el) {
        el.insertBefore(badge, run.lastNode.nextSibling);
        keptBadges.add(badge);
        budgetState.activeCount++;
      }
    }

    for (let i = 0; i < existingSplitBadges.length; i++) {
      if (!keptBadges.has(existingSplitBadges[i])) {
        removeExtensionNode(existingSplitBadges[i]);
        budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
      }
    }
  }

  function cleanupOrphanAfterBadges(rootEl, budgetState) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    const afterBadges = rootEl.querySelectorAll('.fx-badge[data-fx-after-host="1"]');
    for (let i = 0; i < afterBadges.length; i++) {
      const b = afterBadges[i];
      const host = afterBadgeHosts.get(b);
      if (!host || !isNodeConnected(host)) {
        removeExtensionNode(b);
        if (budgetState && typeof budgetState.activeCount === 'number') {
          budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
        }
      }
    }
  }

  function scanStructuredContainers(rootEl, budgetState, styleCache) {
    if (!rootEl || (rootEl.nodeType !== 1 && rootEl.nodeType !== 11)) return;
    cleanupOrphanAfterBadges(rootEl, budgetState);
    const skipCache = new WeakMap();
    if (rootEl.nodeType === 1 && hasSkippableSelfOrAncestor(rootEl, skipCache, styleCache)) return;

    const candidates = [];
    if (rootEl.nodeType === 1 && rootEl.matches && rootEl.matches(CONTAINER_SELECTOR)) {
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
      if (hasSkippableSelfOrAncestor(el, skipCache, styleCache)) continue;

      const existingBadge = getDirectContainerBadge(el);

      if (claimed.has(el)) {
        if (!existingBadge && el.childNodes && el.childNodes.length >= 2 && el.childNodes.length <= 24) {
          scanSplitChildPriceRuns(el, budgetState, styleCache);
        }
        continue;
      }

      // 若子元素已经挂了徽章且不是本容器自己的直接徽章，说明内层已处理；但仍检查同级未识别的拆分主价格（如 Save $5 + $19.99）
      const nestedBadge = el.querySelector ? el.querySelector('.fx-badge') : null;
      if (nestedBadge && nestedBadge !== existingBadge) {
        if (el.childNodes && el.childNodes.length >= 2 && el.childNodes.length <= 24) {
          scanSplitChildPriceRuns(el, budgetState, styleCache);
        }
        markAncestorsClaimed(el, claimed, rootEl);
        continue;
      }

      // 快速数字预筛：无数字且无旧徽章时直接跳过，避免无意义递归与 getComputedStyle
      if (!existingBadge && (!el.textContent || !/\d/.test(el.textContent))) {
        continue;
      }

      // 优先提取结构化价格（跳过 .a-offscreen / <del>，自动合成 <sup> 小数，带 maxLen 早停与 styleCache）
      const extracted = FXP.extractStructuredPrice(el, pageEnv, styleCache);

      if (!extracted) {
        // 若此前挂过徽章但价格被动态删空/改成非价格，及时清理旧徽章
        if (existingBadge) {
          removeExtensionNode(existingBadge);
          afterHostBadges.delete(el);
          delete el.dataset.fxRaw;
          budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
        }
        if (el.childNodes && el.childNodes.length >= 2 && el.childNodes.length <= 24) {
          scanSplitChildPriceRuns(el, budgetState, styleCache);
        }
        continue;
      }

      const info = extracted.info;
      const fingerprint = `${extracted.text}|${info.code}|${info.value}`;

      // 目标币种相同则移除已有徽章并跳过（不占配额）
      if (info.code === targetCurrency) {
        if (existingBadge) {
          removeExtensionNode(existingBadge);
          afterHostBadges.delete(el);
          budgetState.activeCount = Math.max(0, budgetState.activeCount - 1);
        }
        el.dataset.fxRaw = fingerprint;
        markAncestorsClaimed(el, claimed, rootEl);
        continue;
      }

      // DIAG-02：若容器已处理过，比对指纹；指纹变化则原地更新微标（适配 SKU 动态改价）
      if (existingBadge) {
        if (el.dataset.fxRaw !== fingerprint) {
          populateBadgeContent(existingBadge, info, { compact: isCompactHostContext(el) });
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

      ensureStylesForRoot(el);
      const badge = createBadge(info, { compact: isCompactHostContext(el) });
      badge.dataset.fxContainerBadge = '1';
      el.dataset.fxRaw = fingerprint;
      if (shouldMountAfterHost(el, styleCache)) {
        badge.dataset.fxAfterHost = '1';
        el.insertAdjacentElement('afterend', badge);
        afterHostBadges.set(el, badge);
        afterBadgeHosts.set(badge, el);
      } else {
        el.appendChild(badge);
      }
      budgetState.activeCount++;
      markAncestorsClaimed(el, claimed, rootEl);
    }
  }

  // ---------- 自由段落文本节点补充扫描（无 .fx-price 拆壳，保护 React/Vue VDOM） ----------
  function scanFreeTextNodes(rootEl, budgetState, styleCache) {
    if (!rootEl || !document.createTreeWalker) return;

    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      const nv = node.nodeValue;
      if (!nv || !nv.trim() || !/\d/.test(nv)) continue;
      if (isSkippableTextNode(node, styleCache)) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      // 已被容器级徽章覆盖的节点跳过
      if (parent.dataset && parent.dataset.fxRaw) continue;
      if (parent.closest && parent.closest('[data-fx-raw]')) continue;
      // 已紧跟 inline / split 徽章的文本节点检查是否变化
      const nextSib = node.nextSibling;
      if (nextSib && nextSib.nodeType === 1 && nextSib.classList && nextSib.classList.contains('fx-badge')) {
        if (nextSib.dataset.fxSplitBadge === '1') continue;
        if (nextSib.dataset.fxAnchorText === nv) continue;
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

      ensureStylesForRoot(tn);

      // 逆序拆分文本节点并在价格末尾插入 .fx-badge（先切 m.end 再切 m.start，保证每个微标锚点严格匹配自身价格文本）
      const currentNode = tn;
      for (let j = matches.length - 1; j >= 0; j--) {
        if (budgetState.activeCount >= MAX_BADGES) break;
        const m = matches[j];
        try {
          if (m.end < currentNode.nodeValue.length) {
            currentNode.splitText(m.end);
          }
          const priceNode = m.start > 0 ? currentNode.splitText(m.start) : currentNode;
          const badge = createBadge(m, { compact: isCompactHostContext(priceNode.parentElement) });
          badge.dataset.fxInlineBadge = '1';
          badge.dataset.fxAnchorText = priceNode.nodeValue;
          priceNode.parentNode.insertBefore(badge, priceNode.nextSibling);
          budgetState.activeCount++;
        } catch (e) {
          // 忽略拆分异常
        }
      }
    }
  }

  function collectOpenShadowRoots(rootEl, maxRoots) {
    const out = [];
    if (!rootEl || !rootEl.querySelectorAll) return out;
    const limit = maxRoots || 40;
    const queue = [rootEl];
    const visited = new WeakSet();
    while (queue.length > 0 && out.length < limit) {
      const cur = queue.shift();
      if (!cur || visited.has(cur)) continue;
      visited.add(cur);
      if (cur.nodeType === 1 && cur.shadowRoot && cur.shadowRoot.mode === 'open') {
        out.push(cur.shadowRoot);
        queue.push(cur.shadowRoot);
      }
      if (!cur.querySelectorAll) continue;
      const all = cur.querySelectorAll('*');
      for (let i = 0; i < all.length && out.length < limit; i++) {
        const el = all[i];
        if (el.shadowRoot && el.shadowRoot.mode === 'open' && !visited.has(el.shadowRoot)) {
          out.push(el.shadowRoot);
          queue.push(el.shadowRoot);
        }
      }
    }
    return out;
  }

  function scanSubtree(rootEl, skipProfileRefresh, _sharedContext) {
    if (!isAutoActiveOnThisPage() || !rootEl) return;
    if (rootEl.nodeType === 3) {
      rootEl = rootEl.parentElement;
    }
    if (!rootEl || (rootEl.nodeType !== 1 && rootEl.nodeType !== 11)) return;
    if (rootEl.nodeType === 1 && !isNodeConnected(rootEl)) return;
    if (rootEl.nodeType === 1 && isInsideExtensionUI(rootEl)) return;

    if (!skipProfileRefresh) {
      if (!pageEnvReady) {
        refreshPageEnv(rootEl);
      } else {
        refreshPageYenProfile(rootEl);
      }
    }

    const budgetState = (_sharedContext && _sharedContext.budgetState) || { activeCount: getActiveBadgeCount() };
    const styleCache = (_sharedContext && _sharedContext.styleCache) || new WeakMap();

    // 先扫结构化复合容器（含拆分价格子节点序列），再补扫段落自由文本
    scanStructuredContainers(rootEl, budgetState, styleCache);
    if (budgetState.activeCount < MAX_BADGES) {
      scanFreeTextNodes(rootEl, budgetState, styleCache);
    }

    // 穿透 open ShadowRoot（Web Components 价格组件）
    if (!_sharedContext && budgetState.activeCount < MAX_BADGES && rootEl.nodeType === 1) {
      const shadowRoots = collectOpenShadowRoots(rootEl, 40);
      for (let i = 0; i < shadowRoots.length && budgetState.activeCount < MAX_BADGES; i++) {
        const sr = shadowRoots[i];
        knownShadowRoots.add(sr);
        observeShadowRoot(sr);
        scanSubtree(sr, true, { budgetState, styleCache });
      }
    }
  }

  function getActiveRoots() {
    const roots = [document];
    knownShadowRoots.forEach((sr) => {
      if (sr && isNodeConnected(sr.host)) {
        roots.push(sr);
      } else {
        knownShadowRoots.delete(sr);
      }
    });
    return roots;
  }

  function clearBadges() {
    clearDeferredQueue();
    const roots = getActiveRoots();
    for (let r = 0; r < roots.length; r++) {
      const root = roots[r];
      const badges = root.querySelectorAll('.fx-badge');
      for (let i = 0; i < badges.length; i++) {
        removeExtensionNode(badges[i]);
      }
      const hosts = root.querySelectorAll('[data-fx-raw]');
      for (let i = 0; i < hosts.length; i++) {
        afterHostBadges.delete(hosts[i]);
        delete hosts[i].dataset.fxRaw;
      }
    }
  }

  function refreshBadges() {
    const roots = getActiveRoots();
    for (let r = 0; r < roots.length; r++) {
      const badges = roots[r].querySelectorAll('.fx-badge');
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
    if (!isAutoActiveOnThisPage() || dirtyRoots.size === 0) {
      dirtyRoots.clear();
      return;
    }

    const roots = Array.from(dirtyRoots).filter((el) => el && isNodeConnected(el));
    dirtyRoots.clear();
    if (roots.length === 0) return;

    // 去重：若某节点已被其他脏祖先包含则跳过重复扫描
    const minimalRoots = roots.filter((el) => {
      return !roots.some((other) => other !== el && other.contains && other.contains(el));
    });

    const curLang = (document.documentElement && document.documentElement.lang || '').toLowerCase();
    const needYenProfile = pageEnv.pageYenHint === null ||
      curLang !== pageEnv.docLang ||
      minimalRoots.some((el) => el.textContent && /[¥￥]/.test(el.textContent));

    if (needYenProfile) {
      const { prevHint, nextHint } = refreshPageYenProfile(minimalRoots[0]);
      if (prevHint !== nextHint && nextHint && document.body) {
        scanSubtree(document.body, true);
        return;
      }
    }

    const sharedCtx = { budgetState: { activeCount: getActiveBadgeCount() }, styleCache: new WeakMap() };
    for (let i = 0; i < minimalRoots.length; i++) {
      scanSubtree(minimalRoots[i], true, sharedCtx);
    }
  }

  function scheduleDirtyScan(node) {
    if (!isAutoActiveOnThisPage() || !node) return;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || isInsideExtensionUI(el)) return;
    // 若改动发生在已有 data-fx-raw 容器内，向上回溯到该容器根以便比对 SKU 新旧指纹
    const trackedHost = el.closest ? el.closest('[data-fx-raw]') : null;
    dirtyRoots.add(trackedHost || el);

    if (dirtyTimer !== null) clearTimeout(dirtyTimer);
    dirtyTimer = setTimeout(flushDirtyScans, 150);
  }

  const observer = new MutationObserver((mutations) => {
    if (!isAutoActiveOnThisPage()) return;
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
        if (m.removedNodes && m.removedNodes.length > 0) {
          for (let j = 0; j < m.removedNodes.length; j++) {
            const rem = m.removedNodes[j];
            if (rem && rem.nodeType === 1 && !isInsideExtensionUI(rem) && afterHostBadges.has(rem)) {
              removeExtensionNode(afterHostBadges.get(rem));
              afterHostBadges.delete(rem);
            }
          }
        }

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

  const OBSERVER_OPTS = {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
  };

  function observeShadowRoot(sr) {
    if (autoActiveOnPage && sr && isNodeConnected(sr.host)) {
      try {
        observer.observe(sr, OBSERVER_OPTS);
      } catch (e) {}
    }
  }

  function startObserver() {
    if (!document.body) return;
    observer.disconnect();
    observer.observe(document.body, OBSERVER_OPTS);
    knownShadowRoots.forEach((sr) => {
      observeShadowRoot(sr);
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

  let autoActiveOnPage = false;

  function syncAutoRuntimeState() {
    const shouldBeActive = isAutoActiveOnThisPage();
    if (shouldBeActive && !autoActiveOnPage) {
      autoActiveOnPage = true;
      if (!FXS.isCacheValidForToday(latestCache)) {
        triggerDailyEnsureIfStale();
      }
      ensurePageEnv();
      if (document.body) {
        scanSubtree(document.body);
        startObserver();
      }
    } else if (!shouldBeActive && autoActiveOnPage) {
      autoActiveOnPage = false;
      stopObserver();
      clearBadges();
    }
  }

  function triggerDailyEnsureIfStale() {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: 'FX_ENSURE_DAILY', trigger: 'content-init' }, () => {
          void chrome.runtime.lastError;
        });
      }
    } catch (e) {}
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

  function getViewportSize() {
    const docEl = document.documentElement;
    return {
      vw: (docEl && docEl.clientWidth) || window.innerWidth || 1024,
      vh: (docEl && docEl.clientHeight) || window.innerHeight || 768
    };
  }

  function clampPos(x, y, w, h) {
    const { vw, vh } = getViewportSize();
    return {
      x: Math.max(8, Math.min(x, vw - w - 8)),
      y: Math.max(8, Math.min(y, vh - h - 8))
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
    let parentEl = null;
    try {
      const container = sel.getRangeAt(0).commonAncestorContainer;
      parentEl = container.nodeType === 3 ? container.parentElement : container;
      if (parentEl) contextStr = FXP.extractCleanText(parentEl, 120);
    } catch (e) {}

    ensurePageEnv(parentEl || document);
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

    // 4. 底部操作栏（含按站点停用/恢复开关）
    const actions = document.createElement('div');
    actions.className = 'fx-card-actions';

    const leftMeta = document.createElement('div');
    leftMeta.className = 'fx-card-actions-left';

    const showSiteToggle = Boolean(pageEnv.host && (autoEnabled || isCurrentHostDisabled()));
    const hint = document.createElement('span');
    hint.className = 'fx-card-hint';
    hint.textContent = showSiteToggle ? '已同步' : '已同步至弹窗 · 打开即缓存';
    leftMeta.appendChild(hint);

    let siteToggleBtn = null;
    if (showSiteToggle) {
      siteToggleBtn = document.createElement('button');
      siteToggleBtn.type = 'button';
      siteToggleBtn.className = 'fx-site-toggle-btn';
      const syncSiteToggleLabel = () => {
        const off = isCurrentHostDisabled();
        siteToggleBtn.textContent = off ? '在此站恢复微标' : '在此站停用';
        siteToggleBtn.title = off
          ? `在 ${pageEnv.host} 重新启用自动价格微标`
          : `在 ${pageEnv.host} 停用自动价格微标（划词换算不受影响）`;
      };
      syncSiteToggleLabel();
      siteToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const toggled = FXS.toggleDisabledHost(disabledHosts, pageEnv.host);
        disabledHosts = toggled.list;
        FXS.safeStorageSetWithQuotaGuard({ [FXS.KEYS.DISABLED_HOSTS]: disabledHosts });
        syncSiteToggleLabel();
        syncAutoRuntimeState();
      });
      leftMeta.appendChild(siteToggleBtn);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'fx-copy-btn';
    copyBtn.textContent = '复制金额';

    actions.appendChild(leftMeta);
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
      const formattedVal = FXC.fmtAmount(converted, { code: tgtCur.code, adaptiveMicro: true });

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
      if (siteToggleBtn) {
        const off = isCurrentHostDisabled();
        siteToggleBtn.textContent = off ? '在此站恢复微标' : '在此站停用';
      }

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

    // 挂载后读取真实 offsetWidth / offsetHeight 做翻转与可视区边界钳位（扣除滚动条宽度）
    card.style.visibility = 'hidden';
    document.body.appendChild(card);
    const cardW = card.offsetWidth || 288;
    const cardH = card.offsetHeight || (cnyBtn ? 204 : 172);
    const { vh } = getViewportSize();
    let top = rect.bottom + 8;
    if (top + cardH > vh - 8) {
      top = Math.max(8, rect.top - cardH - 8);
    }
    const pos = clampPos(rect.left, top, cardW, cardH);
    card.style.left = `${pos.x}px`;
    card.style.top = `${pos.y}px`;
    card.style.visibility = '';
    selCard = card;
  }

  document.addEventListener('mouseup', (e) => {
    if (isEventInsideExtensionUI(e)) return;
    clearSelectionTimer();
    selectionTimer = setTimeout(() => {
      selectionTimer = null;
      handleSelection();
    }, 50);
  });

  function handleOutsidePointerDown(e) {
    if (!selCard) return;
    if (isEventInsideExtensionUI(e)) return;
    hideSelUI();
  }
  document.addEventListener('pointerdown', handleOutsidePointerDown, { capture: true });
  document.addEventListener('mousedown', handleOutsidePointerDown, { capture: true });

  window.addEventListener('scroll', (e) => {
    if (!selCard) return;
    if (e && e.target && e.target !== document && e.target !== window && isEventInsideExtensionUI(e)) return;
    hideSelUI();
  }, { passive: true, capture: true });

  window.addEventListener('resize', () => {
    if (selCard) hideSelUI();
  }, { passive: true });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideSelUI();
  });

  // ---------- 初始化与跨端存储监听 ----------
  async function init() {
    const stored = await FXS.safeStorageGet([
      FXS.KEYS.CACHE,
      FXS.KEYS.LAST,
      FXS.KEYS.PAGE_AUTO,
      FXS.KEYS.TARGET,
      FXS.KEYS.DISABLED_HOSTS
    ]);

    const cache = stored[FXS.KEYS.CACHE];
    latestCache = cache || null;
    if (FXS.isCacheUsable(cache)) {
      rates = Object.assign({}, FXC.FALLBACK.rates, cache.rates, { USD: 1.0 });
      rateDate = cache.date || FXC.FALLBACK.date;
    }

    if (FXC.isValidCurrency(stored[FXS.KEYS.TARGET])) {
      targetCurrency = stored[FXS.KEYS.TARGET];
    }
    if (stored[FXS.KEYS.LAST] && FXC.isValidCurrency(stored[FXS.KEYS.LAST].currency)) {
      lastUsedCurrency = stored[FXS.KEYS.LAST].currency;
    }
    autoEnabled = stored[FXS.KEYS.PAGE_AUTO] === true;
    disabledHosts = FXS.sanitizeDisabledHosts(stored[FXS.KEYS.DISABLED_HOSTS]);

    // 仅在自动标牌启用且当前域名未停用时才采样页面环境、唤醒日同步并开启扫描/监听
    syncAutoRuntimeState();

    if (
      typeof chrome !== 'undefined' &&
      chrome.runtime &&
      chrome.runtime.onMessage &&
      typeof window !== 'undefined' &&
      window === window.top
    ) {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg && msg.type === 'FX_GET_PAGE_STATUS') {
          sendResponse({
            ok: true,
            host: pageEnv.host,
            disabled: isCurrentHostDisabled(),
            autoEnabled,
            badgeCount: getActiveBadgeCount()
          });
          return false;
        }
        return false;
      });
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;

        if (changes[FXS.KEYS.CACHE] && changes[FXS.KEYS.CACHE].newValue) {
          const c = changes[FXS.KEYS.CACHE].newValue;
          if (FXS.isCacheUsable(c)) {
            latestCache = c;
            rates = Object.assign({}, FXC.FALLBACK.rates, c.rates, { USD: 1.0 });
            rateDate = c.date || rateDate;
            if (isAutoActiveOnThisPage()) refreshBadges();
            // DIAG-12：实时重绘已打开的划选浮层
            if (activeCardUpdater) activeCardUpdater();
          }
        }

        if (changes[FXS.KEYS.TARGET] && FXC.isValidCurrency(changes[FXS.KEYS.TARGET].newValue)) {
          targetCurrency = changes[FXS.KEYS.TARGET].newValue;
          if (isAutoActiveOnThisPage()) {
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

        if (changes[FXS.KEYS.DISABLED_HOSTS] !== undefined) {
          disabledHosts = FXS.sanitizeDisabledHosts(changes[FXS.KEYS.DISABLED_HOSTS].newValue);
          syncAutoRuntimeState();
          if (activeCardUpdater) activeCardUpdater();
        }

        if (changes[FXS.KEYS.PAGE_AUTO] !== undefined) {
          autoEnabled = changes[FXS.KEYS.PAGE_AUTO].newValue === true;
          syncAutoRuntimeState();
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
