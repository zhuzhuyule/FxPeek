'use strict';

importScripts('shared/currencies.js', 'shared/storage.js');

const PRIMARY_API_URL = 'https://open.er-api.com/v6/latest/USD';
const FALLBACK_API_URL = 'https://api.frankfurter.dev/v1/latest?from=USD';
const FRANKFURTER_V1_BASE = 'https://api.frankfurter.dev/v1';
const FETCH_TIMEOUT_MS = 8000;
const HISTORY_FETCH_TIMEOUT_MS = 6000;
const DAILY_ALARM_NAME = 'fx-daily-check';

let inFlightPromise = null;
const historyInFlightMap = new Map();

async function fetchJsonWithTimeout(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      cache: 'no-store'
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid JSON payload');
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function extractDateFromPrimary(data, fallbackDay) {
  if (data && typeof data.time_last_update_utc === 'string') {
    const parsed = new Date(data.time_last_update_utc);
    if (!Number.isNaN(parsed.getTime())) {
      return FXStorage.getLocalDayKey(parsed);
    }
  }
  return fallbackDay;
}

/**
 * 异步非阻塞沉淀活跃已 Pin 货币对的当日快照（异常静默，绝不阻塞主汇率更新链路）
 */
async function recordActivePinSnapshots(rates, dayKey) {
  try {
    if (!rates || typeof rates !== 'object') return;
    const stored = await FXStorage.safeStorageGet([
      FXStorage.KEYS.RECENT,
      FXStorage.KEYS.PIN_SNAPSHOTS
    ]);
    const recentList = FXStorage.sanitizeRecentHistory(stored[FXStorage.KEYS.RECENT]);
    const pinnedItems = recentList.filter((item) => item.pinned);
    if (pinnedItems.length === 0) return;

    const activePairSet = new Set();
    const pairMeta = [];
    for (let i = 0; i < pinnedItems.length; i++) {
      const item = pinnedItems[i];
      const pk = FXStorage.makePairKey(item.from, item.to);
      if (!activePairSet.has(pk)) {
        activePairSet.add(pk);
        pairMeta.push({ pairKey: pk, from: item.from, to: item.to });
      }
    }

    let snapshots = FXStorage.sanitizePinSnapshots(stored[FXStorage.KEYS.PIN_SNAPSHOTS]);
    for (let i = 0; i < pairMeta.length; i++) {
      const m = pairMeta[i];
      const rate = FXCurrencies.getExchangeRate(rates, m.from, m.to);
      if (Number.isFinite(rate) && rate > 0) {
        snapshots = FXStorage.upsertPinSnapshotPoint(snapshots, m.pairKey, dayKey, rate, activePairSet);
      }
    }

    await FXStorage.safeStorageSetWithQuotaGuard(
      { [FXStorage.KEYS.PIN_SNAPSHOTS]: snapshots },
      { activePinnedPairs: activePairSet }
    );
  } catch (e) {
    // 静默捕获，不影响主同步结果
  }
}

async function fetchLiveRates(prevCache, trigger) {
  const now = Date.now();
  const todayKey = FXStorage.getLocalDayKey(now);
  const prevRates = (prevCache && prevCache.rates) ? prevCache.rates : null;
  let primaryErr = null;

  // 1. 主源：open.er-api.com（35/35 全量覆盖）
  try {
    const data = await fetchJsonWithTimeout(PRIMARY_API_URL, FETCH_TIMEOUT_MS);
    if (data.result === 'error' || !data.rates || typeof data.rates !== 'object') {
      throw new Error('Primary API bad payload');
    }
    const candidate = Object.assign({}, data.rates, { USD: 1.0 });
    if (!FXStorage.isCacheUsable({ rates: candidate })) {
      throw new Error('Primary API insufficient rates');
    }
    const { rates, staleCodes } = FXStorage.mergeRatesWithFallback(candidate, prevRates, FXCurrencies.FALLBACK.rates);
    const cacheObj = {
      date: extractDateFromPrimary(data, todayKey),
      rates,
      fetchedAt: now,
      fetchedDay: todayKey,
      provider: 'open-er-api',
      staleCodes,
      refreshTrigger: trigger
    };
    await FXStorage.safeStorageSetWithQuotaGuard({ [FXStorage.KEYS.CACHE]: cacheObj });
    // 等待写入活跃已 Pin 币种对的当日快照，防止 MV3 Service Worker 休眠丢数据或与 FX_GET_HISTORY 竞态
    await recordActivePinSnapshots(rates, todayKey);
    return { ok: true, fromCache: false, cache: cacheObj };
  } catch (e) {
    primaryErr = e;
  }

  // 2. 备源降级：api.frankfurter.dev（合并保护非 ECB 币种并标记 staleCodes）
  try {
    const data = await fetchJsonWithTimeout(FALLBACK_API_URL, FETCH_TIMEOUT_MS);
    if (!data.rates || typeof data.rates !== 'object') {
      throw new Error('Fallback API bad payload');
    }
    const candidate = Object.assign({}, data.rates, { USD: 1.0 });
    if (!FXStorage.isCacheUsable({ rates: candidate })) {
      throw new Error('Fallback API insufficient rates');
    }
    const { rates, staleCodes } = FXStorage.mergeRatesWithFallback(candidate, prevRates, FXCurrencies.FALLBACK.rates);
    const cacheObj = {
      date: data.date || todayKey,
      rates,
      fetchedAt: now,
      fetchedDay: todayKey,
      provider: 'frankfurter',
      staleCodes,
      refreshTrigger: trigger
    };
    await FXStorage.safeStorageSetWithQuotaGuard({ [FXStorage.KEYS.CACHE]: cacheObj });
    await recordActivePinSnapshots(rates, todayKey);
    return { ok: true, fromCache: false, cache: cacheObj };
  } catch (fallbackErr) {
    // 双源均失败：严格保留旧有效缓存，绝不清空
    const errMsg = primaryErr ? `${primaryErr.message || primaryErr}; ${fallbackErr.message || fallbackErr}` : String(fallbackErr);
    return {
      ok: false,
      fromCache: false,
      error: errMsg,
      cache: FXStorage.isCacheUsable(prevCache) ? prevCache : null
    };
  }
}

async function runRatesSync({ force, trigger }) {
  const stored = await FXStorage.safeStorageGet([FXStorage.KEYS.CACHE]);
  const prevCache = stored[FXStorage.KEYS.CACHE] || null;

  if (!force && FXStorage.isCacheValidForToday(prevCache)) {
    return { ok: true, fromCache: true, cache: prevCache };
  }

  // 单飞防重：已有在途拉取直接复用，避免并发重复请求
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = fetchLiveRates(prevCache, trigger || (force ? 'manual-force' : 'daily-auto'))
    .finally(() => {
      inFlightPromise = null;
    });

  return inFlightPromise;
}

/**
 * 解析 Frankfurter 区间响应为升序 { day, rate }[]
 */
function parseFrankfurterRangePoints(data, targetCode) {
  if (!data || typeof data !== 'object' || !data.rates || typeof data.rates !== 'object') {
    return [];
  }
  const days = Object.keys(data.rates).filter((d) => FXStorage.isValidDayKey(d)).sort();
  const points = [];
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const row = data.rates[day];
    if (!row || typeof row !== 'object') continue;
    const rate = Number(row[targetCode]);
    if (Number.isFinite(rate) && rate > 0) {
      points.push({ day, rate });
    }
  }
  return points;
}

/**
 * v1.5.0 FX_GET_HISTORY 历史走势查询与容灾管道
 * 1. 7 种非 ECB 币种（TWD/VND/EGP/CLP/RUB/AED/SAR）严禁发起任何网络请求，直走 fx-pin-snapshots
 * 2. ECB 币种：当日有效缓存 -> historyInFlightMap 单飞 -> Frankfurter 30 天拉取（6000ms）-> <=14 天旧缓存 -> 本地快照 -> error
 */
async function getHistorySeries({ from, to, force }) {
  if (!FXCurrencies.isValidCurrency(from) || !FXCurrencies.isValidCurrency(to) || from === to) {
    return {
      ok: false,
      source: 'error',
      pairKey: `${String(from || '')}->${String(to || '')}`,
      supportedByFrankfurter: false,
      points: [],
      error: 'Invalid currency pair'
    };
  }

  const pairKey = FXStorage.makePairKey(from, to);
  const todayKey = FXStorage.getLocalDayKey(Date.now());
  const supported = FXCurrencies.isFrankfurterSupported(from, to);

  // 规则 1：7 种非 ECB 币种严格 0 次外网请求，直走本地每日快照
  if (!supported) {
    const stored = await FXStorage.safeStorageGet([FXStorage.KEYS.PIN_SNAPSHOTS]);
    const snapshots = FXStorage.sanitizePinSnapshots(stored[FXStorage.KEYS.PIN_SNAPSHOTS]);
    const snapPoints = snapshots[pairKey] ? snapshots[pairKey].points : [];
    return {
      ok: true,
      source: 'local-snapshots',
      pairKey,
      supportedByFrankfurter: false,
      points: snapPoints,
      fetchedDay: todayKey,
      fetchedAt: snapshots[pairKey] ? snapshots[pairKey].updatedAt : Date.now()
    };
  }

  // 规则 2：检查当日有效缓存
  const stored = await FXStorage.safeStorageGet([
    FXStorage.KEYS.HISTORY_CACHE,
    FXStorage.KEYS.PIN_SNAPSHOTS
  ]);
  const historyCache = FXStorage.sanitizeHistoryCache(stored[FXStorage.KEYS.HISTORY_CACHE]);
  const snapshots = FXStorage.sanitizePinSnapshots(stored[FXStorage.KEYS.PIN_SNAPSHOTS]);
  const cachedEntry = historyCache[pairKey] || null;
  const snapPoints = snapshots[pairKey] ? snapshots[pairKey].points : [];

  if (!force && cachedEntry && cachedEntry.fetchedDay === todayKey && cachedEntry.points.length >= 2) {
    // 异步刷新 LRU 访问时间，不阻塞返回
    const touched = FXStorage.putHistoryCacheEntry(historyCache, pairKey, {
      fetchedDay: cachedEntry.fetchedDay,
      fetchedAt: cachedEntry.fetchedAt,
      lastAccessedAt: Date.now(),
      points: cachedEntry.points
    });
    FXStorage.safeStorageSetWithQuotaGuard({ [FXStorage.KEYS.HISTORY_CACHE]: touched });
    return {
      ok: true,
      source: 'frankfurter-cache',
      pairKey,
      supportedByFrankfurter: true,
      points: cachedEntry.points,
      fetchedDay: cachedEntry.fetchedDay,
      fetchedAt: cachedEntry.fetchedAt
    };
  }

  // 规则 3：单飞去重（同货币对并发 Hover 仅发 1 次请求）
  if (!force && historyInFlightMap.has(pairKey)) {
    return historyInFlightMap.get(pairKey);
  }

  const fetchTask = (async () => {
    const startDay = FXStorage.shiftLocalDayKey(todayKey, -29);
    const url = `${FRANKFURTER_V1_BASE}/${startDay}..${todayKey}?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`;

    try {
      const data = await fetchJsonWithTimeout(url, HISTORY_FETCH_TIMEOUT_MS);
      const points = parseFrankfurterRangePoints(data, to);
      if (points.length < 2) {
        throw new Error('Insufficient history points');
      }

      const now = Date.now();
      const latestStored = await FXStorage.safeStorageGet([FXStorage.KEYS.HISTORY_CACHE]);
      const latestCache = FXStorage.sanitizeHistoryCache(latestStored[FXStorage.KEYS.HISTORY_CACHE]);
      const nextCache = FXStorage.putHistoryCacheEntry(latestCache, pairKey, {
        fetchedDay: todayKey,
        fetchedAt: now,
        lastAccessedAt: now,
        points
      });
      await FXStorage.safeStorageSetWithQuotaGuard({ [FXStorage.KEYS.HISTORY_CACHE]: nextCache });

      return {
        ok: true,
        source: 'frankfurter-live',
        pairKey,
        supportedByFrankfurter: true,
        points,
        fetchedDay: todayKey,
        fetchedAt: now
      };
    } catch (err) {
      // 回退 1：<= 14 天旧缓存
      if (
        cachedEntry &&
        cachedEntry.points.length >= 2 &&
        FXStorage.diffLocalDays(cachedEntry.fetchedDay, todayKey) <= FXStorage.MAX_HISTORY_STALE_DAYS
      ) {
        return {
          ok: true,
          source: 'frankfurter-stale-cache',
          pairKey,
          supportedByFrankfurter: true,
          points: cachedEntry.points,
          fetchedDay: cachedEntry.fetchedDay,
          fetchedAt: cachedEntry.fetchedAt
        };
      }

      // 回退 2：本地每日快照（>= 2 点画图）
      if (snapPoints.length >= 2) {
        return {
          ok: true,
          source: 'local-snapshots',
          pairKey,
          supportedByFrankfurter: true,
          points: snapPoints,
          fetchedDay: todayKey,
          fetchedAt: snapshots[pairKey] ? snapshots[pairKey].updatedAt : Date.now()
        };
      }

      // 回退 3：无缓存且快照 < 2 点 -> error（前端渲染基准对比卡 + 重试按钮）
      return {
        ok: false,
        source: 'error',
        pairKey,
        supportedByFrankfurter: true,
        points: snapPoints,
        error: String(err && err.message ? err.message : err)
      };
    }
  })().finally(() => {
    historyInFlightMap.delete(pairKey);
  });

  historyInFlightMap.set(pairKey, fetchTask);
  return fetchTask;
}

function ensureDailyAlarm() {
  if (!chrome.alarms) return;
  try {
    chrome.alarms.get(DAILY_ALARM_NAME, (existing) => {
      if (chrome.runtime.lastError || !existing) {
        chrome.alarms.create(DAILY_ALARM_NAME, { periodInMinutes: 60 });
      }
    });
  } catch (e) {
    // 忽略 alarms 异常
  }
}

chrome.runtime.onInstalled.addListener(() => {
  ensureDailyAlarm();
  runRatesSync({ force: false, trigger: 'install' });
});

chrome.runtime.onStartup.addListener(() => {
  ensureDailyAlarm();
  runRatesSync({ force: false, trigger: 'startup' });
});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === DAILY_ALARM_NAME) {
      runRatesSync({ force: false, trigger: 'daily-alarm' });
    }
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'FX_ENSURE_DAILY') {
    runRatesSync({ force: false, trigger: msg.trigger || 'daily-auto' })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }

  if (msg.type === 'FX_REFRESH_FORCE') {
    runRatesSync({ force: true, trigger: 'manual-force' })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }

  if (msg.type === 'FX_GET_HISTORY') {
    getHistorySeries({
      from: msg.from,
      to: msg.to,
      force: Boolean(msg.force)
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({
        ok: false,
        source: 'error',
        pairKey: `${String(msg.from || '')}->${String(msg.to || '')}`,
        supportedByFrankfurter: false,
        points: [],
        error: String(err && err.message ? err.message : err)
      }));
    return true;
  }

  return false;
});

ensureDailyAlarm();
