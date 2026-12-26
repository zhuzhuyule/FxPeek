(function (root) {
  'use strict';

  const FXCurrencies = root.FXCurrencies || (typeof require === 'function' ? require('./currencies.js') : null);

  /**
   * FXPEEK-I18N-NUMFMT：运行时惰性取 FXParser。
   * manifest/popup.html 加载顺序为 currencies -> storage -> parser，
   * 严禁在顶部一次性捕获（浏览器态顶部时 FXParser 尚未挂载）。
   */
  function getFxParser() {
    if (root.FXParser) return root.FXParser;
    if (typeof require === 'function') {
      try {
        return require('./parser.js');
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  /**
   * 解析器缺位兜底（理论不可达：全部调用方均先于本文件加载 parser.js）
   */
  function legacyParseInputNumber(s) {
    const cleaned = String(s == null ? '' : s).replace(/[\s\u00A0\u202F'\u2019\u2018]/g, '');
    if (!/^\d+(?:[.,]\d{1,5})?$/.test(cleaned)) return null;
    return Number(cleaned.replace(',', '.'));
  }

  const KEYS = {
    CACHE: 'fx-cache',
    LAST: 'fx-last',
    PAGE_AUTO: 'fx-page-auto',
    TARGET: 'fx-target-currency',
    RECENT: 'fx-recent-history',
    CUSTOM_AMOUNTS: 'fx-custom-amounts',
    // v1.5.0 新增存储键
    QUICK_ROWS: 'fx-quick-rows',
    POPULAR_ORDER: 'fx-popular-order',
    HISTORY_CACHE: 'fx-history-cache',
    PIN_SNAPSHOTS: 'fx-pin-snapshots',
    // v1.5.1 新增弹窗尺寸持久化键（E6 回收绝不清除）
    POPUP_SIZE: 'fx-popup-size',
    // v1.6.0 新增三连参照与常用价折叠配置键（E6 回收绝不清除）
    THIRD_REF_ENABLED: 'fx-third-ref-enabled',
    THIRD_REF_CURRENCY: 'fx-third-ref-currency',
    AMOUNTS_EXPANDED: 'fx-amounts-expanded',
    // v1.8.0 按站点停用名单与首次自动标牌引导状态（E6 回收绝不清除）
    DISABLED_HOSTS: 'fx-disabled-hosts',
    ONBOARDING_DISMISSED: 'fx-onboarding-dismissed'
  };

  const MAX_AMOUNT = 99999999999; // 11 位整数上限（防 GBP->VND 溢出及科学计数法）
  const MAX_RECENT = 6;
  const MAX_PINNED = 6;
  const MAX_UNPINNED = 6;
  const MAX_CUSTOM_AMOUNTS = 12;
  const MAX_CUSTOM_AMOUNT_VALUE = 999999999; // 9 位整数上限
  const MIN_CUSTOM_AMOUNT_VALUE = 0.01;
  const MIN_QUICK_ROWS = 1;
  const MAX_QUICK_ROWS = 6;
  const DEFAULT_QUICK_ROWS = 2;
  const MAX_HISTORY_CACHE_PAIRS = 20;
  const MAX_HISTORY_STALE_DAYS = 14;
  const MAX_PIN_SNAPSHOT_PAIRS = 24;
  const MAX_PIN_SNAPSHOT_DAYS = 30;
  const DEFAULT_POPUP_WIDTH = 480;
  const DEFAULT_POPUP_HEIGHT = 596;
  const LEGACY_DEFAULT_POPUP_WIDTH = 468;
  const LEGACY_DEFAULT_POPUP_HEIGHT = 560;
  const MIN_POPUP_WIDTH = 388;
  const MAX_POPUP_WIDTH = 760;
  const MIN_POPUP_HEIGHT = 440;
  const MAX_POPUP_HEIGHT = 596;
  const POPUP_SIZE_SCHEMA_VERSION = 2;
  const DEFAULT_THIRD_REF_CURRENCY = 'USD';
  const THIRD_FALLBACK_ORDER = ['USD', 'EUR', 'CNY', 'GBP'];
  const VALID_PIN_RATE_SOURCES = new Set(['live', 'cache', 'fallback']);
  const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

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

  function isValidDayKey(dayKey) {
    if (typeof dayKey !== 'string' || !DAY_KEY_RE.test(dayKey)) return false;
    const parts = dayKey.split('-');
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function parseLocalDayKey(dayKey) {
    if (!isValidDayKey(dayKey)) return null;
    const parts = dayKey.split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function shiftLocalDayKey(dayKey, deltaDays) {
    const base = parseLocalDayKey(dayKey) || new Date();
    const shifted = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (Number(deltaDays) || 0));
    return getLocalDayKey(shifted);
  }

  function diffLocalDays(fromDayKey, toDayKey) {
    const d1 = parseLocalDayKey(fromDayKey);
    const d2 = parseLocalDayKey(toDayKey);
    if (!d1 || !d2) return 0;
    const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
    const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
    return Math.round((utc2 - utc1) / 86400000);
  }

  function formatLocalDateTime(ts, withSeconds) {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return withSeconds ? `${base}:${pad2(d.getSeconds())}` : base;
  }

  function formatMonthDayTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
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
   * 1~6 行快捷网格配置自愈解析
   */
  function resolveQuickRows(raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < MIN_QUICK_ROWS || n > MAX_QUICK_ROWS) {
      return DEFAULT_QUICK_ROWS;
    }
    return n;
  }

  /**
   * 35 币种优先序自愈解析
   */
  function resolvePopularOrder(raw) {
    if (FXCurrencies && typeof FXCurrencies.sanitizePopularOrder === 'function') {
      return FXCurrencies.sanitizePopularOrder(raw);
    }
    return Array.isArray(raw) ? raw.slice() : [];
  }

  /**
   * 金额归一化字符串（用于 LRU 去重键）
   */
  function normalizeAmount(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '';
    const fixed = n.toFixed(4);
    return fixed.replace(/\.?0+$/, '');
  }

  function makeRecentKey(from, to, amount) {
    return `${from}->${to}:${normalizeAmount(amount)}`;
  }

  function makePairKey(from, to) {
    return `${from}->${to}`;
  }

  function isValidPairKey(pairKey) {
    if (typeof pairKey !== 'string') return false;
    const parts = pairKey.split('->');
    if (parts.length !== 2) return false;
    const from = parts[0];
    const to = parts[1];
    if (!from || !to || from === to) return false;
    if (!FXCurrencies) return true;
    return FXCurrencies.isValidCurrency(from) && FXCurrencies.isValidCurrency(to);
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

  function normalizeRecentRecord(item) {
    const amount = Number(normalizeAmount(item.amount));
    const key = makeRecentKey(item.from, item.to, amount);
    const updatedAt = Number.isFinite(Number(item.updatedAt)) && Number(item.updatedAt) > 0
      ? Number(item.updatedAt)
      : Date.now();

    let pinned = item.pinned === true;
    let pinnedAt = null;
    let pinnedRate = null;
    let pinnedConverted = null;
    let pinnedDay = null;
    let pinnedRateSource = null;

    if (pinned) {
      const rateNum = Number(item.pinnedRate);
      const atNum = Number(item.pinnedAt);
      // 脏数据自愈：pinnedRate 非有限正数或缺失 pinnedAt 时降级为未固定
      if (Number.isFinite(rateNum) && rateNum > 0 && Number.isFinite(atNum) && atNum > 0) {
        pinnedAt = atNum;
        pinnedRate = rateNum;
        const convNum = Number(item.pinnedConverted);
        pinnedConverted = Number.isFinite(convNum) && convNum >= 0 ? convNum : amount * rateNum;
        pinnedDay = isValidDayKey(item.pinnedDay) ? item.pinnedDay : getLocalDayKey(atNum);
        pinnedRateSource = VALID_PIN_RATE_SOURCES.has(item.pinnedRateSource) ? item.pinnedRateSource : 'cache';
      } else {
        pinned = false;
      }
    }

    return {
      key,
      amount,
      from: item.from,
      to: item.to,
      updatedAt,
      pinned,
      pinnedAt,
      pinnedRate,
      pinnedConverted,
      pinnedDay,
      pinnedRateSource
    };
  }

  /**
   * 原地兼容升级 v1.4.x -> RecentRecordV15[]
   * 独立配额：最多 6 Pin（pinnedAt 倒序）+ 最多 6 普通 LRU（updatedAt 倒序）
   */
  function sanitizeRecentHistory(raw) {
    if (!Array.isArray(raw)) return [];
    const byKey = new Map();

    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      if (!isValidRecentRecord(item)) continue;
      const rec = normalizeRecentRecord(item);
      const existing = byKey.get(rec.key);
      if (!existing) {
        byKey.set(rec.key, rec);
      } else if (rec.pinned && !existing.pinned) {
        byKey.set(rec.key, rec);
      } else if (rec.pinned === existing.pinned) {
        const recScore = rec.pinned ? (rec.pinnedAt || rec.updatedAt) : rec.updatedAt;
        const exScore = existing.pinned ? (existing.pinnedAt || existing.updatedAt) : existing.updatedAt;
        if (recScore > exScore) {
          byKey.set(rec.key, rec);
        }
      }
    }

    const pinnedList = [];
    const unpinnedList = [];
    byKey.forEach((rec) => {
      if (rec.pinned) pinnedList.push(rec);
      else unpinnedList.push(rec);
    });

    pinnedList.sort((a, b) => ((b.pinnedAt || 0) - (a.pinnedAt || 0)) || (b.updatedAt - a.updatedAt));
    unpinnedList.sort((a, b) => b.updatedAt - a.updatedAt);

    return pinnedList.slice(0, MAX_PINNED).concat(unpinnedList.slice(0, MAX_UNPINNED));
  }

  /**
   * 写入/置顶最近使用记录（v1.5.0 E9 铁律：命中已 Pin 同 key 时严禁新建行、严禁覆写 pinned*，仅更新 updatedAt）
   */
  function upsertRecentHistory(list, entry) {
    const clean = sanitizeRecentHistory(list);
    if (!entry || !isValidRecentRecord(entry)) return clean;

    const amount = Number(normalizeAmount(entry.amount));
    const key = makeRecentKey(entry.from, entry.to, amount);
    const updatedAt = Number.isFinite(Number(entry.updatedAt)) && Number(entry.updatedAt) > 0
      ? Number(entry.updatedAt)
      : Date.now();

    const existingPinned = clean.find((item) => item.key === key && item.pinned);
    if (existingPinned) {
      const next = clean.map((item) => (
        item.key === key
          ? Object.assign({}, item, { updatedAt })
          : item
      ));
      return sanitizeRecentHistory(next);
    }

    const pinnedList = clean.filter((item) => item.pinned);
    const unpinnedList = clean.filter((item) => !item.pinned && item.key !== key);
    unpinnedList.unshift({
      key,
      amount,
      from: entry.from,
      to: entry.to,
      updatedAt,
      pinned: false,
      pinnedAt: null,
      pinnedRate: null,
      pinnedConverted: null,
      pinnedDay: null,
      pinnedRateSource: null
    });

    return pinnedList.slice(0, MAX_PINNED).concat(unpinnedList.slice(0, MAX_UNPINNED));
  }

  /**
   * 固定一条最近转化记录（独立配额 MAX_PINNED = 6）
   */
  function pinRecentHistory(list, key, snapshot) {
    const clean = sanitizeRecentHistory(list);
    const target = clean.find((item) => item.key === key);
    if (!target) {
      return { ok: false, reason: 'not_found', list: clean };
    }
    if (target.pinned) {
      return { ok: true, list: clean, item: target, alreadyPinned: true };
    }

    const pinnedCount = clean.reduce((acc, item) => acc + (item.pinned ? 1 : 0), 0);
    if (pinnedCount >= MAX_PINNED) {
      return {
        ok: false,
        reason: 'limit',
        list: clean,
        message: `最多固定 ${MAX_PINNED} 条记录，请先取消一条已固定记录`
      };
    }

    const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
    const pinnedRate = Number(snap.pinnedRate);
    if (!Number.isFinite(pinnedRate) || pinnedRate <= 0) {
      return { ok: false, reason: 'invalid_rate', list: clean, message: '当前汇率异常，暂时无法固定' };
    }

    const pinnedAt = Number.isFinite(Number(snap.pinnedAt)) && Number(snap.pinnedAt) > 0
      ? Number(snap.pinnedAt)
      : Date.now();
    const pinnedDay = isValidDayKey(snap.pinnedDay) ? snap.pinnedDay : getLocalDayKey(pinnedAt);
    const pinnedConverted = Number.isFinite(Number(snap.pinnedConverted))
      ? Number(snap.pinnedConverted)
      : target.amount * pinnedRate;
    const pinnedRateSource = VALID_PIN_RATE_SOURCES.has(snap.pinnedRateSource) ? snap.pinnedRateSource : 'cache';

    const updatedItem = Object.assign({}, target, {
      pinned: true,
      pinnedAt,
      pinnedRate,
      pinnedConverted,
      pinnedDay,
      pinnedRateSource
    });

    const next = clean.map((item) => (item.key === key ? updatedItem : item));
    return { ok: true, list: sanitizeRecentHistory(next), item: updatedItem };
  }

  /**
   * 取消固定：清空 pinned* 字段并移至普通 LRU 首位（超 6 淘汰最旧普通项）
   */
  function unpinRecentHistory(list, key, nowTs) {
    const clean = sanitizeRecentHistory(list);
    const target = clean.find((item) => item.key === key);
    if (!target) {
      return { ok: false, reason: 'not_found', list: clean };
    }
    if (!target.pinned) {
      return { ok: true, list: clean };
    }

    const updatedAt = Number.isFinite(Number(nowTs)) && Number(nowTs) > 0 ? Number(nowTs) : Date.now();
    const pinnedList = clean.filter((item) => item.pinned && item.key !== key);
    const unpinnedList = clean.filter((item) => !item.pinned && item.key !== key);
    unpinnedList.unshift({
      key: target.key,
      amount: target.amount,
      from: target.from,
      to: target.to,
      updatedAt,
      pinned: false,
      pinnedAt: null,
      pinnedRate: null,
      pinnedConverted: null,
      pinnedDay: null,
      pinnedRateSource: null
    });

    return {
      ok: true,
      list: pinnedList.slice(0, MAX_PINNED).concat(unpinnedList.slice(0, MAX_UNPINNED))
    };
  }

  /**
   * E10 清空保护：仅删除未固定记录，完整保留所有已 Pin 项
   */
  function clearUnpinnedRecentHistory(list) {
    const clean = sanitizeRecentHistory(list);
    const kept = [];
    const removed = [];
    for (let i = 0; i < clean.length; i++) {
      if (clean[i].pinned) kept.push(clean[i]);
      else removed.push(clean[i]);
    }
    return { list: kept, removed };
  }

  function removeRecentHistory(list, key) {
    return sanitizeRecentHistory(list).filter((item) => item.key !== key);
  }

  /**
   * 清洗 fx-pin-snapshots（<=24 对 × 30 自然日升序）
   */
  function sanitizePointsArray(rawPoints, maxDays) {
    if (!Array.isArray(rawPoints)) return [];
    const byDay = new Map();
    for (let i = 0; i < rawPoints.length; i++) {
      const p = rawPoints[i];
      if (!p || typeof p !== 'object') continue;
      if (!isValidDayKey(p.day)) continue;
      const r = Number(p.rate);
      if (!Number.isFinite(r) || r <= 0) continue;
      byDay.set(p.day, r);
    }
    const sortedDays = Array.from(byDay.keys()).sort();
    const trimmed = maxDays && sortedDays.length > maxDays
      ? sortedDays.slice(sortedDays.length - maxDays)
      : sortedDays;
    return trimmed.map((day) => ({ day, rate: byDay.get(day) }));
  }

  function sanitizePinSnapshots(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i++) {
      const pairKey = keys[i];
      if (!isValidPairKey(pairKey)) continue;
      const entry = raw[pairKey];
      if (!entry || typeof entry !== 'object') continue;
      const points = sanitizePointsArray(entry.points, MAX_PIN_SNAPSHOT_DAYS);
      if (points.length === 0) continue;
      out[pairKey] = {
        updatedAt: Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : Date.now(),
        points
      };
    }
    return out;
  }

  function upsertPinSnapshotPoint(rawSnapshots, pairKey, dayKey, rate, activePinnedPairSet) {
    const snapshots = sanitizePinSnapshots(rawSnapshots);
    if (!isValidPairKey(pairKey) || !isValidDayKey(dayKey)) return snapshots;
    const rateNum = Number(rate);
    if (!Number.isFinite(rateNum) || rateNum <= 0) return snapshots;

    const existing = snapshots[pairKey];
    const nextPoints = existing ? existing.points.slice() : [];
    nextPoints.push({ day: dayKey, rate: rateNum });
    snapshots[pairKey] = {
      updatedAt: Date.now(),
      points: sanitizePointsArray(nextPoints, MAX_PIN_SNAPSHOT_DAYS)
    };

    const allKeys = Object.keys(snapshots);
    if (allKeys.length > MAX_PIN_SNAPSHOT_PAIRS) {
      const activeSet = activePinnedPairSet instanceof Set ? activePinnedPairSet : new Set();
      // 优先淘汰无活跃 Pin 引用的最旧对
      const candidates = allKeys.slice().sort((a, b) => {
        const aActive = activeSet.has(a) ? 1 : 0;
        const bActive = activeSet.has(b) ? 1 : 0;
        if (aActive !== bActive) return aActive - bActive;
        return (snapshots[a].updatedAt || 0) - (snapshots[b].updatedAt || 0);
      });
      const removeCount = allKeys.length - MAX_PIN_SNAPSHOT_PAIRS;
      for (let i = 0; i < removeCount; i++) {
        if (candidates[i] !== pairKey) {
          delete snapshots[candidates[i]];
        }
      }
    }

    return snapshots;
  }

  /**
   * 清洗 fx-history-cache（<=20 对 LRU）
   */
  function sanitizeHistoryCache(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i++) {
      const pairKey = keys[i];
      if (!isValidPairKey(pairKey)) continue;
      const entry = raw[pairKey];
      if (!entry || typeof entry !== 'object') continue;
      if (!isValidDayKey(entry.fetchedDay)) continue;
      const points = sanitizePointsArray(entry.points, 35);
      if (points.length === 0) continue;
      out[pairKey] = {
        fetchedDay: entry.fetchedDay,
        fetchedAt: Number.isFinite(Number(entry.fetchedAt)) ? Number(entry.fetchedAt) : Date.now(),
        lastAccessedAt: Number.isFinite(Number(entry.lastAccessedAt)) ? Number(entry.lastAccessedAt) : Date.now(),
        points
      };
    }
    return out;
  }

  function putHistoryCacheEntry(rawCache, pairKey, entry) {
    const cache = sanitizeHistoryCache(rawCache);
    if (!isValidPairKey(pairKey) || !entry || !isValidDayKey(entry.fetchedDay)) return cache;
    const points = sanitizePointsArray(entry.points, 35);
    if (points.length === 0) return cache;

    const now = Date.now();
    cache[pairKey] = {
      fetchedDay: entry.fetchedDay,
      fetchedAt: Number.isFinite(Number(entry.fetchedAt)) ? Number(entry.fetchedAt) : now,
      lastAccessedAt: Number.isFinite(Number(entry.lastAccessedAt)) ? Number(entry.lastAccessedAt) : now,
      points
    };

    const allKeys = Object.keys(cache);
    if (allKeys.length > MAX_HISTORY_CACHE_PAIRS) {
      allKeys.sort((a, b) => (cache[a].lastAccessedAt || 0) - (cache[b].lastAccessedAt || 0));
      const excess = allKeys.length - MAX_HISTORY_CACHE_PAIRS;
      for (let i = 0; i < excess; i++) {
        if (allKeys[i] !== pairKey) {
          delete cache[allKeys[i]];
        }
      }
    }

    return cache;
  }

  /**
   * 常用价解析：undefined 走默认 8 项；[] 严格保持空数组不重置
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
   * 新增常用价校验（FXPEEK-I18N-NUMFMT：接入 parseLocalizedNumber，
   * 支持逗号小数/本地千分位/瑞郎撇号/印度分组，根治 "19,99" 被放大为 1999）
   */
  function validateAndAddCustomAmount(list, rawInput, currencyHint) {
    const current = Array.isArray(list) ? list.slice() : [];
    if (current.length >= MAX_CUSTOM_AMOUNTS) {
      return { ok: false, reason: 'limit', message: `最多添加 ${MAX_CUSTOM_AMOUNTS} 个常用价` };
    }
    const raw = String(rawInput == null ? '' : rawInput).trim();
    if (!raw) {
      return { ok: false, reason: 'empty', message: '请输入有效金额' };
    }
    const parser = getFxParser();
    const parsed = parser && typeof parser.parseLocalizedNumber === 'function'
      ? parser.parseLocalizedNumber(raw, currencyHint)
      : legacyParseInputNumber(raw);
    if (parsed === null || !Number.isFinite(parsed) || parsed <= 0) {
      return { ok: false, reason: 'invalid', message: '仅支持正数金额' };
    }
    const rounded = Number(parsed.toFixed(2));
    if (Math.abs(rounded - parsed) > 1e-9) {
      return { ok: false, reason: 'decimals', message: '最多支持 2 位小数' };
    }
    if (Math.floor(parsed) > MAX_CUSTOM_AMOUNT_VALUE) {
      return { ok: false, reason: 'range', message: '金额超出上限（最大 999,999,999）' };
    }
    if (parsed < MIN_CUSTOM_AMOUNT_VALUE || parsed > MAX_CUSTOM_AMOUNT_VALUE) {
      return { ok: false, reason: 'range', message: '金额须在 0.01 ~ 999,999,999 之间' };
    }
    const val = Number(parsed.toFixed(2));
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
   * 安全四则运算求值器（零 eval / 零 new Function，递归下降语法分析）：
   * - 仅在含 + - * / ( ) × ÷ ＋ － ＊ ／ （ ） 时激活；纯数字串返回 { isExpression: false }
   * - 支持括号内一元正负号（如 100 + (-5)），拒绝整式前置负号（-5）
   * - 支持输入中段宽容预览（如 "4.99 * " 暂求前缀值 4.99，isComplete: false）
   * - 除零、括号不配对、非法数字或结果 <= 0 返回 value: null
   */
  function normalizeExpressionOps(str) {
    return String(str == null ? '' : str)
      .replace(/×|\uFF0A/g, '*')
      .replace(/÷|\uFF0F/g, '/')
      .replace(/\uFF0B/g, '+')
      .replace(/\uFF0D/g, '-')
      .replace(/\uFF08/g, '(')
      .replace(/\uFF09/g, ')');
  }

  function evaluateTokens(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) return null;
    let pos = 0;

    function parseFactor(allowUnary) {
      const tok = tokens[pos];
      if (!tok) return null;
      if (allowUnary && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        pos++;
        const inner = parseFactor(false);
        if (inner === null) return null;
        return tok.value === '-' ? -inner : inner;
      }
      if (tok.type === 'num') {
        pos++;
        return tok.value;
      }
      if (tok.type === 'paren' && tok.value === '(') {
        pos++;
        const inner = parseExpr(true);
        const close = tokens[pos];
        if (inner === null || !close || close.type !== 'paren' || close.value !== ')') {
          return null;
        }
        pos++;
        return inner;
      }
      return null;
    }

    function parseTerm(allowUnary) {
      let left = parseFactor(allowUnary);
      if (left === null) return null;
      while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '*' || tokens[pos].value === '/')) {
        const op = tokens[pos].value;
        pos++;
        const right = parseFactor(false);
        if (right === null) return null;
        if (op === '/') {
          if (right === 0) return null;
          left = left / right;
        } else {
          left = left * right;
        }
      }
      return left;
    }

    function parseExpr(allowUnary) {
      let left = parseTerm(allowUnary);
      if (left === null) return null;
      while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '+' || tokens[pos].value === '-')) {
        const op = tokens[pos].value;
        pos++;
        const right = parseTerm(false);
        if (right === null) return null;
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    const result = parseExpr(false);
    if (result === null || pos !== tokens.length) return null;
    if (!Number.isFinite(result) || result <= 0) return null;
    return Number(result.toFixed(6));
  }

  function evaluateAmountExpression(rawStr, currencyHint) {
    const normalized = normalizeExpressionOps(rawStr);
    if (!/[+\-*/()]/.test(normalized)) {
      return { isExpression: false };
    }
    const trimmed = normalized.trim();
    if (!trimmed) return { isExpression: true, isComplete: false, value: null };

    const parser = getFxParser();
    const parseWith = (input) => (parser && typeof parser.parseLocalizedNumber === 'function'
      ? parser.parseLocalizedNumber(input, currencyHint)
      : legacyParseInputNumber(input));

    const tokens = [];
    let i = 0;
    let numCount = 0;
    while (i < trimmed.length) {
      const ch = trimmed[i];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        i++;
        continue;
      }
      if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
        tokens.push({ type: 'op', value: ch });
        i++;
        continue;
      }
      if (ch === '(' || ch === ')') {
        tokens.push({ type: 'paren', value: ch });
        i++;
        continue;
      }
      const start = i;
      while (i < trimmed.length && /[\d.,'\u2019\u2018\u00A0\u202F ]/.test(trimmed[i])) {
        i++;
      }
      const rawNum = trimmed.slice(start, i).trim();
      if (!rawNum) return { isExpression: true, isComplete: false, value: null };
      const parsed = parseWith(rawNum);
      if (parsed === null || !Number.isFinite(parsed)) {
        return { isExpression: true, isComplete: false, value: null };
      }
      tokens.push({ type: 'num', value: parsed });
      numCount++;
    }

    if (numCount === 0 || tokens.length === 0) {
      return { isExpression: true, isComplete: false, value: null };
    }

    const lastTok = tokens[tokens.length - 1];
    if (lastTok.type === 'op') {
      const prefix = tokens.slice(0, -1);
      let balance = 0;
      for (let k = 0; k < prefix.length; k++) {
        if (prefix[k].type === 'paren') {
          balance += prefix[k].value === '(' ? 1 : -1;
          if (balance < 0) return { isExpression: true, isComplete: false, value: null };
        }
      }
      if (balance === 0 && prefix.some((t) => t.type === 'num')) {
        const prefixVal = evaluateTokens(prefix);
        return { isExpression: true, isComplete: false, value: prefixVal };
      }
      return { isExpression: true, isComplete: false, value: null };
    }

    const fullVal = evaluateTokens(tokens);
    if (fullVal === null) {
      return { isExpression: true, isComplete: false, value: null };
    }
    return { isExpression: true, isComplete: true, value: fullVal };
  }

  /**
   * 边界 E4：主输入框净化（FXPEEK-I18N-NUMFMT + v1.8.0 安全四则运算）
   * - 新增 currencyHint 参：按当前源币种小数符/分组符规则求值，保留合法逗号/点/撇号/空格与四则运算符；
   * - 严禁改写用户已键入的合法文本（零光标跳动），仅剥离非法字符与句首孤立负号；
   * - 末尾孤立分隔符（如 19, / 19. / 19'）或运算符（如 4.99 * ）临时按前缀求值且不改写输入文本；
   * - 上限 99,999,999,999 钳位（拦截 e E 由字符白名单与 keydown 共同保证）。
   */
  function sanitizeMainAmountInput(rawStr, currencyHint) {
    const s0 = String(rawStr == null ? '' : rawStr)
      .replace(/[^0-9.,'\u2019\u2018\s\u00A0\u202F+\-*/×÷()＋－＊／（）]/g, '')
      .replace(/^[-\uFF0D]+/, '');
    if (!s0.trim()) {
      return { text: '', value: null, clamped: false, isExpression: false, isCompleteExpression: false };
    }

    if (/[+\-*/×÷()＋－＊／（）]/.test(s0)) {
      const exprRes = evaluateAmountExpression(s0, currencyHint);
      if (exprRes.value === null) {
        return { text: s0, value: null, clamped: false, isExpression: true, isCompleteExpression: false };
      }
      if (exprRes.value > MAX_AMOUNT) {
        return {
          text: s0,
          value: MAX_AMOUNT,
          clamped: true,
          isExpression: true,
          isCompleteExpression: Boolean(exprRes.isComplete)
        };
      }
      return {
        text: s0,
        value: exprRes.value,
        clamped: false,
        isExpression: true,
        isCompleteExpression: Boolean(exprRes.isComplete)
      };
    }

    const parser = getFxParser();
    const parseWith = (input) => (parser && typeof parser.parseLocalizedNumber === 'function'
      ? parser.parseLocalizedNumber(input, currencyHint)
      : legacyParseInputNumber(input));

    let value = parseWith(s0);
    if (value === null && /[.,'\u2019\u2018\u00A0\u202F]$/.test(s0)) {
      value = parseWith(s0.slice(0, -1));
    }

    if (value === null) {
      // 残缺/非法串：文本原样保留（输入态不翻写），数值按无效处理由上层回退上次有效金额
      return { text: s0, value: null, clamped: false, isExpression: false, isCompleteExpression: false };
    }

    if (value > MAX_AMOUNT) {
      return { text: String(MAX_AMOUNT), value: MAX_AMOUNT, clamped: true, isExpression: false, isCompleteExpression: false };
    }
    return { text: s0, value, clamped: false, isExpression: false, isCompleteExpression: false };
  }

  /**
   * 边界 E5：粘贴文本智能净化（FXPEEK-I18N-NUMFMT 升级）
   * - 新增 currencyHint 参并透传 parseLocalizedNumber（VND 下 1.299 -> 1299 等上下文消歧）；
   * - 图形符号剥离集扩至全部 35 币种符号（含韩文 원）；白名单放行撇号/空格（1'299.50 / 1 299,50）；
   * - 严禁末尾无脑 replace(/[\s,]/g, '') 兜底（根治 "19,99" 粘贴被放大 100×）。
   */
  function parsePastedAmountAndCurrency(rawText, parserApi, currencyHint) {
    const text = String(rawText == null ? '' : rawText).trim();
    if (!text) return { ok: false, reason: 'empty' };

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

    if (parserApi && typeof parserApi.parseLocalizedNumber === 'function') {
      const cleanedNum = normalized.replace(/[¥$€£₩₺₱฿₽₹₫₪円원]/g, '').trim();
      if (/^\d[\d.,'\u2019\u2018\s\u00A0\u202F]*$/.test(cleanedNum)) {
        const val = parserApi.parseLocalizedNumber(cleanedNum, currencyHint);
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

    return { ok: false, reason: 'non_numeric', message: '粘贴内容不含有效金额' };
  }

  // ---------- v1.8.0 按站点停用名单纯函数 ----------
  const MAX_DISABLED_HOSTS = 200;

  function normalizeHostname(raw) {
    if (typeof raw !== 'string') return '';
    let s = raw.trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
    s = s.split(/[/?#]/)[0];
    if (s.startsWith('[')) {
      const endBracket = s.indexOf(']');
      if (endBracket === -1) return '';
      const ipv6 = s.slice(0, endBracket + 1);
      return /^\[[0-9a-f:]+\]$/.test(ipv6) && ipv6.length <= 253 ? ipv6 : '';
    }
    s = s.replace(/:\d+$/, '');
    s = s.replace(/\.+$/, '');
    if (!s || s.length > 253 || !/^[a-z0-9.-]+$/.test(s)) return '';
    if (s.startsWith('.') || s.includes('..')) return '';
    return s;
  }

  function sanitizeDisabledHosts(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const h = normalizeHostname(raw[i]);
      if (!h || seen.has(h)) continue;
      seen.add(h);
      out.push(h);
      if (out.length >= MAX_DISABLED_HOSTS) break;
    }
    return out;
  }

  function isHostDisabled(host, list) {
    const h = normalizeHostname(host);
    if (!h) return false;
    const clean = sanitizeDisabledHosts(list);
    return clean.includes(h);
  }

  function toggleDisabledHost(list, host, forceState) {
    const clean = sanitizeDisabledHosts(list);
    const h = normalizeHostname(host);
    if (!h) return { disabled: false, list: clean };
    const exists = clean.includes(h);
    const nextDisabled = typeof forceState === 'boolean' ? forceState : !exists;
    let nextList;
    if (nextDisabled) {
      nextList = exists ? clean : clean.concat([h]).slice(-MAX_DISABLED_HOSTS);
    } else {
      nextList = clean.filter((item) => item !== h);
    }
    return { disabled: nextDisabled, list: nextList };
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

  async function safeStorageRemove(keys) {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        await chrome.storage.local.remove(keys);
        return { ok: true };
      }
    } catch (e) {
      return { ok: false, error: e };
    }
    return { ok: false };
  }

  /**
   * 清洗并钳位弹窗尺寸至合法区间（[388, 760] x [440, 596]），非法输入回退默认 480x596
   */
  function sanitizePopupSize(raw) {
    if (!raw || typeof raw !== 'object') {
      return { width: DEFAULT_POPUP_WIDTH, height: DEFAULT_POPUP_HEIGHT };
    }
    const wNum = Number(raw.width);
    const hNum = Number(raw.height);
    if (!Number.isFinite(wNum) || !Number.isFinite(hNum)) {
      return { width: DEFAULT_POPUP_WIDTH, height: DEFAULT_POPUP_HEIGHT };
    }
    return {
      width: Math.max(MIN_POPUP_WIDTH, Math.min(MAX_POPUP_WIDTH, Math.round(wNum))),
      height: Math.max(MIN_POPUP_HEIGHT, Math.min(MAX_POPUP_HEIGHT, Math.round(hNum)))
    };
  }

  /**
   * 判断清洗后的弹窗尺寸是否为默认尺寸（480x596）
   */
  function isDefaultPopupSize(size) {
    const clean = sanitizePopupSize(size);
    return clean.width === DEFAULT_POPUP_WIDTH && clean.height === DEFAULT_POPUP_HEIGHT;
  }

  /**
   * v1.6.0 Popup v2 尺寸无损迁移与校验：
   * - 无存储/脏数据 -> 480x596, v:2, userAdjusted:false, migrated:false
   * - v===2 && !userAdjusted -> 480x596, v:2, userAdjusted:false, migrated:false
   * - v===2 && userAdjusted -> 钳位合法范围, v:2, userAdjusted:true, migrated:(仅钳位变化时为 true)
   * - 无 v 且精确 468x560（旧默认） -> 升级至 480x596, v:2, userAdjusted:false, migrated:true
   * - 无 v 且非 468x560（旧手调） -> 保留并钳位, v:2, userAdjusted:true, migrated:true
   */
  function resolveMigratedPopupSize(raw) {
    if (!raw || typeof raw !== 'object') {
      return {
        width: DEFAULT_POPUP_WIDTH,
        height: DEFAULT_POPUP_HEIGHT,
        v: POPUP_SIZE_SCHEMA_VERSION,
        userAdjusted: false,
        migrated: false
      };
    }
    const wNum = Number(raw.width);
    const hNum = Number(raw.height);
    if (!Number.isFinite(wNum) || !Number.isFinite(hNum)) {
      return {
        width: DEFAULT_POPUP_WIDTH,
        height: DEFAULT_POPUP_HEIGHT,
        v: POPUP_SIZE_SCHEMA_VERSION,
        userAdjusted: false,
        migrated: false
      };
    }
    if (raw.v === POPUP_SIZE_SCHEMA_VERSION) {
      if (!raw.userAdjusted) {
        return {
          width: DEFAULT_POPUP_WIDTH,
          height: DEFAULT_POPUP_HEIGHT,
          v: POPUP_SIZE_SCHEMA_VERSION,
          userAdjusted: false,
          migrated: false
        };
      }
      const clean = sanitizePopupSize(raw);
      const clamped = clean.width !== raw.width || clean.height !== raw.height;
      return {
        width: clean.width,
        height: clean.height,
        v: POPUP_SIZE_SCHEMA_VERSION,
        userAdjusted: true,
        migrated: clamped
      };
    }
    const roundedW = Math.round(wNum);
    const roundedH = Math.round(hNum);
    if (roundedW === LEGACY_DEFAULT_POPUP_WIDTH && roundedH === LEGACY_DEFAULT_POPUP_HEIGHT) {
      return {
        width: DEFAULT_POPUP_WIDTH,
        height: DEFAULT_POPUP_HEIGHT,
        v: POPUP_SIZE_SCHEMA_VERSION,
        userAdjusted: false,
        migrated: true
      };
    }
    const clean = sanitizePopupSize(raw);
    return {
      width: clean.width,
      height: clean.height,
      v: POPUP_SIZE_SCHEMA_VERSION,
      userAdjusted: true,
      migrated: true
    };
  }

  /**
   * 2+1 第三参考币种显隐开关（仅 raw === false 为 false，默认 true）
   */
  function resolveThirdRefEnabled(raw) {
    return raw === false ? false : true;
  }

  /**
   * 2+1 第三参考偏好币种（非法回退 USD）
   */
  function resolveThirdRefCurrency(raw) {
    if (typeof raw === 'string' && FXCurrencies && FXCurrencies.isValidCurrency(raw)) {
      return raw;
    }
    return DEFAULT_THIRD_REF_CURRENCY;
  }

  /**
   * 2+1 第三参考展示币种智能避重派生（永不篡改偏好落盘值）
   */
  function resolveEffectiveThirdCurrency(source, target, preferred) {
    const pref = resolveThirdRefCurrency(preferred);
    if (pref !== source && pref !== target) {
      return { effective: pref, preferred: pref, isFallback: false };
    }
    for (let i = 0; i < THIRD_FALLBACK_ORDER.length; i++) {
      const code = THIRD_FALLBACK_ORDER[i];
      if (code !== source && code !== target) {
        return { effective: code, preferred: pref, isFallback: true };
      }
    }
    return { effective: 'GBP', preferred: pref, isFallback: true };
  }

  /**
   * 常用价展开态开关（仅 raw === true 为 true，默认折叠 false）
   */
  function resolveAmountsExpanded(raw) {
    return raw === true;
  }

  /**
   * E6 分级写超配额释放保护：
   * ① 清 fx-history-cache -> ② 裁剪无活跃 Pin 引用的 fx-pin-snapshots -> ③ 裁剪未固定普通 LRU
   * 严禁丢失已 Pin 记录与 fx-cache
   */
  async function safeStorageSetWithQuotaGuard(payload, opts) {
    const first = await safeStorageSet(payload);
    if (first.ok) return { ok: true, reclaimedStep: 0 };

    // 1. 释放 fx-history-cache（除非本次正是写它，写它时仅保留新条目）
    if (!Object.prototype.hasOwnProperty.call(payload, KEYS.HISTORY_CACHE)) {
      await safeStorageRemove([KEYS.HISTORY_CACHE]);
      const retry1 = await safeStorageSet(payload);
      if (retry1.ok) return { ok: true, reclaimedStep: 1 };
    }

    // 2. 裁剪非活跃 fx-pin-snapshots
    try {
      const snapStored = await safeStorageGet([KEYS.RECENT, KEYS.PIN_SNAPSHOTS]);
      const recentList = sanitizeRecentHistory(snapStored[KEYS.RECENT]);
      const activePairs = (opts && opts.activePinnedPairs instanceof Set)
        ? opts.activePinnedPairs
        : new Set(recentList.filter((r) => r.pinned).map((r) => makePairKey(r.from, r.to)));
      const snaps = sanitizePinSnapshots(snapStored[KEYS.PIN_SNAPSHOTS]);
      const trimmedSnaps = {};
      Object.keys(snaps).forEach((k) => {
        if (activePairs.has(k)) trimmedSnaps[k] = snaps[k];
      });
      await safeStorageSet({ [KEYS.PIN_SNAPSHOTS]: trimmedSnaps });
      const retry2 = await safeStorageSet(payload);
      if (retry2.ok) return { ok: true, reclaimedStep: 2 };
    } catch (e) {
      // ignore
    }

    // 3. 裁剪未固定普通 LRU（保留全部已 Pin 记录与 fx-cache）
    try {
      const recStored = await safeStorageGet([KEYS.RECENT]);
      const recentList = sanitizeRecentHistory(recStored[KEYS.RECENT]);
      const pinnedOnly = recentList.filter((r) => r.pinned);
      if (!Object.prototype.hasOwnProperty.call(payload, KEYS.RECENT)) {
        await safeStorageSet({ [KEYS.RECENT]: pinnedOnly });
        const retry3 = await safeStorageSet(payload);
        if (retry3.ok) return { ok: true, reclaimedStep: 3 };
      }
    } catch (e) {
      // ignore
    }

    return { ok: false, error: first.error, reclaimedStep: 3 };
  }

  /**
   * 历史记录写入（E6：分级释放后仍失败仅裁剪未固定项，绝不丢已 Pin 项）
   */
  async function safeSetRecentHistory(list) {
    const sanitized = sanitizeRecentHistory(list);
    const res = await safeStorageSetWithQuotaGuard({ [KEYS.RECENT]: sanitized });
    if (res.ok) return { ok: true, list: sanitized };

    const pinnedOnly = sanitized.filter((item) => item.pinned);
    const unpinnedTrimmed = sanitized.filter((item) => !item.pinned).slice(0, 2);
    const fallbackList = pinnedOnly.concat(unpinnedTrimmed);
    const retry = await safeStorageSet({ [KEYS.RECENT]: fallbackList });
    if (retry.ok) return { ok: true, list: fallbackList, truncated: true };

    const pinRetry = await safeStorageSet({ [KEYS.RECENT]: pinnedOnly });
    return { ok: pinRetry.ok, list: pinnedOnly, truncated: true };
  }

  const api = {
    KEYS,
    MAX_AMOUNT,
    MAX_RECENT,
    MAX_PINNED,
    MAX_UNPINNED,
    MAX_CUSTOM_AMOUNTS,
    MAX_CUSTOM_AMOUNT_VALUE,
    MIN_CUSTOM_AMOUNT_VALUE,
    MIN_QUICK_ROWS,
    MAX_QUICK_ROWS,
    DEFAULT_QUICK_ROWS,
    MAX_HISTORY_CACHE_PAIRS,
    MAX_HISTORY_STALE_DAYS,
    MAX_PIN_SNAPSHOT_PAIRS,
    MAX_PIN_SNAPSHOT_DAYS,
    DEFAULT_POPUP_WIDTH,
    DEFAULT_POPUP_HEIGHT,
    LEGACY_DEFAULT_POPUP_WIDTH,
    LEGACY_DEFAULT_POPUP_HEIGHT,
    MIN_POPUP_WIDTH,
    MAX_POPUP_WIDTH,
    MIN_POPUP_HEIGHT,
    MAX_POPUP_HEIGHT,
    POPUP_SIZE_SCHEMA_VERSION,
    DEFAULT_THIRD_REF_CURRENCY,
    THIRD_FALLBACK_ORDER,
    getLocalDayKey,
    isValidDayKey,
    shiftLocalDayKey,
    diffLocalDays,
    formatLocalDateTime,
    formatMonthDayTime,
    isCacheUsable,
    isCacheValidForToday,
    mergeRatesWithFallback,
    resolveQuickRows,
    resolvePopularOrder,
    normalizeAmount,
    makeRecentKey,
    makePairKey,
    isValidPairKey,
    sanitizeRecentHistory,
    upsertRecentHistory,
    pinRecentHistory,
    unpinRecentHistory,
    clearUnpinnedRecentHistory,
    removeRecentHistory,
    sanitizePinSnapshots,
    upsertPinSnapshotPoint,
    sanitizeHistoryCache,
    putHistoryCacheEntry,
    resolveCustomAmounts,
    validateAndAddCustomAmount,
    removeCustomAmount,
    isCustomAmountsDefault,
    resolveCurrencyCollisionOnTargetChange,
    resolveCurrencyCollisionOnSourceChange,
    evaluateAmountExpression,
    sanitizeMainAmountInput,
    parsePastedAmountAndCurrency,
    normalizeHostname,
    sanitizeDisabledHosts,
    isHostDisabled,
    toggleDisabledHost,
    safeStorageGet,
    safeStorageSet,
    safeStorageRemove,
    safeStorageSetWithQuotaGuard,
    sanitizePopupSize,
    isDefaultPopupSize,
    resolveMigratedPopupSize,
    resolveThirdRefEnabled,
    resolveThirdRefCurrency,
    resolveEffectiveThirdCurrency,
    resolveAmountsExpanded,
    safeSetRecentHistory
  };

  root.FXStorage = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
