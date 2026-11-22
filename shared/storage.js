(function (root) {
  'use strict';

  const FXCurrencies = root.FXCurrencies || (typeof require === 'function' ? require('./currencies.js') : null);

  const KEYS = {
    CACHE: 'fx-cache',
    LAST: 'fx-last',
    PAGE_AUTO: 'fx-page-auto',
    TARGET: 'fx-target-currency',
    RECENT: 'fx-recent-history',
    CUSTOM_AMOUNTS: 'fx-custom-amounts'
  };

  const MAX_AMOUNT = 99999999999; // 11 位整数上限（防 GBP->VND 溢出及科学计数法）
  const MAX_RECENT = 6;
  const MAX_CUSTOM_AMOUNTS = 12;
  const MAX_CUSTOM_AMOUNT_VALUE = 999999999; // 9 位整数上限
  const MIN_CUSTOM_AMOUNT_VALUE = 0.01;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /**
   * 本地时区自然日 YYYY-MM-DD（严禁使用 UTC 截断以免跨 0 点偏差）
   */
  function getLocalDayKey(ts) {
    const d = ts instanceof Date ? ts : new Date(typeof ts === 'number' && Number.isFinite(ts) ? ts : Date.now());
    if (Number.isNaN(d.getTime())) {
      const now = new Date();
      return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    }
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function formatLocalDateTime(ts, withSeconds) {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return withSeconds ? `${base}:${pad2(d.getSeconds())}` : base;
  }

  /**
   * 校验缓存载荷是否合法可用（USD === 1 且有效币种数 >= 10）
   */
  function isCacheUsable(cache) {
    if (!cache || typeof cache !== 'object' || !cache.rates || typeof cache.rates !== 'object') {
      return false;
    }
    if (Number(cache.rates.USD) !== 1) return false;
    let validCount = 0;
    const keys = Object.keys(cache.rates);
    for (let i = 0; i < keys.length; i++) {
      const v = Number(cache.rates[keys[i]]);
      if (Number.isFinite(v) && v > 0) validCount++;
    }
    return validCount >= 10;
  }

  /**
   * 本地自然日缓存有效判定（UX §5.1 + DIAG-13）
   * 需同时满足：rates 合法、provider !== 'fallback'、fetchedDay === todayLocal
   */
  function isCacheValidForToday(cache, nowTs) {
    if (!isCacheUsable(cache)) return false;
    if (cache.provider === 'fallback') return false;
    const today = getLocalDayKey(nowTs !== undefined ? nowTs : Date.now());
    const fetchedDay = cache.fetchedDay || (cache.fetchedAt ? getLocalDayKey(cache.fetchedAt) : '');
    return fetchedDay === today;
  }

  /**
   * 合并新拉取汇率与旧缓存 / FALLBACK，保护非 ECB 币种不丢，并输出 staleCodes
   */
  function mergeRatesWithFallback(newRates, prevCacheRates, fallbackRates) {
    const fb = fallbackRates || (FXCurrencies ? FXCurrencies.FALLBACK.rates : { USD: 1.0 });
    const prev = (prevCacheRates && typeof prevCacheRates === 'object') ? prevCacheRates : {};
    const incoming = (newRates && typeof newRates === 'object') ? newRates : {};

    const merged = Object.assign({}, fb);
    for (const k of Object.keys(prev)) {
      const v = Number(prev[k]);
      if (Number.isFinite(v) && v > 0) merged[k] = v;
    }
    for (const k of Object.keys(incoming)) {
      const v = Number(incoming[k]);
      if (Number.isFinite(v) && v > 0) merged[k] = v;
    }
    merged.USD = 1.0;

    const staleCodes = [];
    if (FXCurrencies && Array.isArray(FXCurrencies.ALL_CURRENCIES)) {
      for (let i = 0; i < FXCurrencies.ALL_CURRENCIES.length; i++) {
        const code = FXCurrencies.ALL_CURRENCIES[i].code;
        if (code === 'USD') continue;
        const v = Number(incoming[code]);
        if (!Number.isFinite(v) || v <= 0) {
          staleCodes.push(code);
        }
      }
    }

    return { rates: merged, staleCodes };
  }

  /**
   * 金额归一化字符串（用于 LRU 去重键）
   */
  function normalizeAmount(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '';
    // 最多保留 4 位小数并去除尾部 0，不用科学计数法
    const fixed = n.toFixed(4);
    return fixed.replace(/\.?0+$/, '');
  }

  function makeRecentKey(from, to, amount) {
    return `${from}->${to}:${normalizeAmount(amount)}`;
  }

  function isValidRecentRecord(item) {
    if (!item || typeof item !== 'object') return false;
    const amt = Number(item.amount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > MAX_AMOUNT) return false;
    if (!FXCurrencies || !FXCurrencies.isValidCurrency(item.from) || !FXCurrencies.isValidCurrency(item.to)) {
      return false;
    }
    if (item.from === item.to) return false;
    return true;
  }

  function sanitizeRecentHistory(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    const sorted = raw.slice().sort((a, b) => (Number(b && b.updatedAt) || 0) - (Number(a && a.updatedAt) || 0));
    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i];
      if (!isValidRecentRecord(item)) continue;
      const key = makeRecentKey(item.from, item.to, item.amount);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        amount: Number(normalizeAmount(item.amount)),
        from: item.from,
        to: item.to,
        updatedAt: Number(item.updatedAt) || Date.now()
      });
      if (out.length >= MAX_RECENT) break;
    }
    return out;
  }

  /**
   * 写入/置顶最近使用记录（上限 6 条 LRU，不存过时折算值）
   */
  function upsertRecentHistory(list, entry) {
    const clean = sanitizeRecentHistory(list);
    if (!entry || !isValidRecentRecord(entry)) return clean;

    const amount = Number(normalizeAmount(entry.amount));
    const key = makeRecentKey(entry.from, entry.to, amount);
    const updatedAt = Number(entry.updatedAt) || Date.now();

    const filtered = clean.filter((item) => item.key !== key);
    filtered.unshift({
      key,
      amount,
      from: entry.from,
      to: entry.to,
      updatedAt
    });
    return filtered.slice(0, MAX_RECENT);
  }

  function removeRecentHistory(list, key) {
    return sanitizeRecentHistory(list).filter((item) => item.key !== key);
  }

  /**
   * 常用价解析：undefined 走默认 8 项；[] 严格保持空数组不重置（UX §5.3）
   */
  function resolveCustomAmounts(storedVal) {
    const defaults = FXCurrencies ? FXCurrencies.DEFAULT_COMMON_AMOUNTS.slice() : [5, 10, 20, 50, 100, 200, 500, 1000];
    if (storedVal === undefined || storedVal === null) {
      return defaults;
    }
    if (!Array.isArray(storedVal)) {
      return defaults;
    }
    if (storedVal.length === 0) {
      return [];
    }
    const unique = [];
    for (let i = 0; i < storedVal.length; i++) {
      const n = Number(storedVal[i]);
      if (!Number.isFinite(n) || n < MIN_CUSTOM_AMOUNT_VALUE || n > MAX_CUSTOM_AMOUNT_VALUE) continue;
      const rounded = Number(n.toFixed(2));
      if (Math.abs(rounded - n) > 1e-9) continue;
      if (!unique.some((x) => Math.abs(x - rounded) < 1e-9)) {
        unique.push(rounded);
      }
      if (unique.length >= MAX_CUSTOM_AMOUNTS) break;
    }
    unique.sort((a, b) => a - b);
    return unique;
  }

  /**
   * 新增常用价校验（严格对齐 UX §5.3 & AC-FN-05）
   * 拦截：0 / 负数 / 非数字 / >2 位小数 / >9 位整数 / 重复 / 超 12 个上限
   */
  function validateAndAddCustomAmount(list, rawInput) {
    const current = Array.isArray(list) ? list.slice() : [];
    if (current.length >= MAX_CUSTOM_AMOUNTS) {
      return { ok: false, reason: 'limit', message: `最多添加 ${MAX_CUSTOM_AMOUNTS} 个常用价` };
    }
    const cleaned = String(rawInput == null ? '' : rawInput).replace(/[\s,]/g, '');
    if (!cleaned) {
      return { ok: false, reason: 'empty', message: '请输入有效金额' };
    }
    // 严格拒绝负号、科学计数法、超过 2 位小数
    if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
      return { ok: false, reason: 'invalid', message: '仅支持正数金额' };
    }
    const dotIdx = cleaned.indexOf('.');
    if (dotIdx !== -1 && cleaned.length - dotIdx - 1 > 2) {
      return { ok: false, reason: 'decimals', message: '最多支持 2 位小数' };
    }
    const intPart = dotIdx === -1 ? cleaned : cleaned.slice(0, dotIdx);
    const trimmedInt = intPart.replace(/^0+/, '') || '0';
    if (trimmedInt.length > 9) {
      return { ok: false, reason: 'range', message: '金额超出上限（最大 999,999,999）' };
    }
    const val = Number(cleaned);
    if (!Number.isFinite(val) || val < MIN_CUSTOM_AMOUNT_VALUE || val > MAX_CUSTOM_AMOUNT_VALUE) {
      return { ok: false, reason: 'range', message: '金额须在 0.01 ~ 999,999,999 之间' };
    }
    const existing = current.find((x) => Math.abs(x - val) < 1e-9);
    if (existing !== undefined) {
      return { ok: false, reason: 'duplicate', existingValue: existing, message: '该常用价已存在' };
    }
    const nextList = current.concat([val]).sort((a, b) => a - b);
    return { ok: true, value: val, list: nextList };
  }

  function removeCustomAmount(list, val) {
    const current = Array.isArray(list) ? list : [];
    return current.filter((x) => Math.abs(x - Number(val)) >= 1e-9);
  }

  function isCustomAmountsDefault(list) {
    const defaults = FXCurrencies ? FXCurrencies.DEFAULT_COMMON_AMOUNTS : [5, 10, 20, 50, 100, 200, 500, 1000];
    if (!Array.isArray(list) || list.length !== defaults.length) return false;
    for (let i = 0; i < defaults.length; i++) {
      if (Math.abs(list[i] - defaults[i]) >= 1e-9) return false;
    }
    return true;
  }

  /**
   * 边界 E1：改目标币种撞车（newTarget === currentSource）-> 源币种自动互换为 oldTarget
   */
  function resolveCurrencyCollisionOnTargetChange(currentSource, oldTarget, newTarget) {
    if (newTarget === currentSource) {
      const nextSource = (oldTarget && oldTarget !== newTarget) ? oldTarget : (newTarget === 'USD' ? 'CNY' : 'USD');
      return { source: nextSource, target: newTarget, swapped: true };
    }
    return { source: currentSource, target: newTarget, swapped: false };
  }

  /**
   * 边界 E2：改源币种撞车（newSource === currentTarget）-> 严禁静默改全局目标，返回 1:1 标记
   */
  function resolveCurrencyCollisionOnSourceChange(newSource, currentTarget) {
    return {
      source: newSource,
      target: currentTarget,
      isSame: newSource === currentTarget
    };
  }

  /**
   * 边界 E4：主输入框净化（拦截 - + e E，上限 99,999,999,999，最多 4 位小数）
   */
  function sanitizeMainAmountInput(rawStr) {
    let s = String(rawStr == null ? '' : rawStr);
    // 剥离千分位与空格、禁止负号加号与科学计数字符
    s = s.replace(/[\s,]/g, '').replace(/[^0-9.]/g, '');
    if (!s) return { text: '', value: null, clamped: false };

    const firstDot = s.indexOf('.');
    if (firstDot !== -1) {
      const before = s.slice(0, firstDot);
      const after = s.slice(firstDot + 1).replace(/\./g, '').slice(0, 4);
      s = `${before || '0'}.${after}`;
    }

    // 规范前导零（如 0012 -> 12，保留 0.xx 和单独 0）
    if (s.indexOf('.') === -1) {
      s = s.replace(/^0+(?=\d)/, '');
    } else {
      const [intP, decP] = s.split('.');
      s = `${intP.replace(/^0+(?=\d)/, '') || '0'}.${decP}`;
    }

    const intPart = s.split('.')[0];
    if (intPart.length > 11) {
      return { text: String(MAX_AMOUNT), value: MAX_AMOUNT, clamped: true };
    }

    const num = Number(s);
    if (!Number.isFinite(num)) return { text: '', value: null, clamped: false };
    if (num > MAX_AMOUNT) {
      return { text: String(MAX_AMOUNT), value: MAX_AMOUNT, clamped: true };
    }
    return { text: s, value: num, clamped: false };
  }

  /**
   * 边界 E5：粘贴文本智能净化（$1,299.50 / JP¥15,000 / 裸 ¥ 不猜源 / 非数字拒收）
   */
  function parsePastedAmountAndCurrency(rawText, parserApi) {
    const text = String(rawText == null ? '' : rawText).trim();
    if (!text) return { ok: false, reason: 'empty' };

    // 检测裸 ¥（非 CN¥ / JP¥ / 人民币 / 日元 / 円）
    const normalized = text.replace(/￥/g, '¥').replace(/＄/g, '$');
    const hasExplicitCnyJpy = /(?:CN\s*¥|JP\s*¥|CNY|JPY|RMB|人民币|日元|日币|円)/i.test(normalized);
    const hasBareYen = normalized.includes('¥') && !hasExplicitCnyJpy;

    if (parserApi && typeof parserApi.parseSinglePrice === 'function') {
      const parsed = parserApi.parseSinglePrice(text, text, {});
      if (parsed && Number.isFinite(parsed.value) && parsed.value >= 0) {
        const clampedVal = Math.min(parsed.value, MAX_AMOUNT);
        const formattedText = normalizeAmount(clampedVal) || '0';
        return {
          ok: true,
          value: clampedVal,
          text: formattedText,
          currency: hasBareYen ? null : parsed.code,
          bareYen: hasBareYen
        };
      }
    }

    // 尝试裸数字解析（支持欧式与千分位）
    if (parserApi && typeof parserApi.parseLocalizedNumber === 'function') {
      const cleanedNum = normalized.replace(/[¥$€£]/g, '').trim();
      if (/^\d[\d.,\s\u00A0\u202F]*$/.test(cleanedNum)) {
        const val = parserApi.parseLocalizedNumber(cleanedNum);
        if (val !== null && Number.isFinite(val) && val >= 0) {
          const clampedVal = Math.min(val, MAX_AMOUNT);
          return {
            ok: true,
            value: clampedVal,
            text: clampedVal === 0 ? '0' : normalizeAmount(clampedVal),
            currency: null,
            bareYen: hasBareYen
          };
        }
      }
    }

    // 简单兜底纯数字
    const plain = normalized.replace(/[\s,]/g, '');
    if (/^\d+(?:\.\d{1,4})?$/.test(plain)) {
      const val = Math.min(Number(plain), MAX_AMOUNT);
      return {
        ok: true,
        value: val,
        text: val === 0 ? '0' : normalizeAmount(val),
        currency: null,
        bareYen: false
      };
    }

    return { ok: false, reason: 'non_numeric', message: '粘贴内容不含有效金额' };
  }

  /**
   * 容错存储读取（E6）
   */
  async function safeStorageGet(keys) {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const res = await chrome.storage.local.get(keys);
        return res || {};
      }
    } catch (e) {
      // 降级返回空对象，严禁白屏
    }
    return {};
  }

  /**
   * 容错存储写入（E6）
   */
  async function safeStorageSet(obj) {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        await chrome.storage.local.set(obj);
        return { ok: true };
      }
    } catch (e) {
      return { ok: false, error: e };
    }
    return { ok: false, error: new Error('storage unavailable') };
  }

  /**
   * 历史记录写入（E6：超配额时截断至 3 条重试 1 次）
   */
  async function safeSetRecentHistory(list) {
    const sanitized = sanitizeRecentHistory(list);
    const res = await safeStorageSet({ [KEYS.RECENT]: sanitized });
    if (res.ok) return { ok: true, list: sanitized };
    const truncated = sanitized.slice(0, 3);
    const retry = await safeStorageSet({ [KEYS.RECENT]: truncated });
    return { ok: retry.ok, list: truncated, truncated: true };
  }

  const api = {
    KEYS,
    MAX_AMOUNT,
    MAX_RECENT,
    MAX_CUSTOM_AMOUNTS,
    MAX_CUSTOM_AMOUNT_VALUE,
    MIN_CUSTOM_AMOUNT_VALUE,
    getLocalDayKey,
    formatLocalDateTime,
    isCacheUsable,
    isCacheValidForToday,
    mergeRatesWithFallback,
    normalizeAmount,
    makeRecentKey,
    sanitizeRecentHistory,
    upsertRecentHistory,
    removeRecentHistory,
    resolveCustomAmounts,
    validateAndAddCustomAmount,
    removeCustomAmount,
    isCustomAmountsDefault,
    resolveCurrencyCollisionOnTargetChange,
    resolveCurrencyCollisionOnSourceChange,
    sanitizeMainAmountInput,
    parsePastedAmountAndCurrency,
    safeStorageGet,
    safeStorageSet,
    safeSetRecentHistory
  };

  root.FXStorage = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
