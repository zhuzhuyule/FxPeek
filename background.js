'use strict';

importScripts('shared/currencies.js', 'shared/storage.js');

const PRIMARY_API_URL = 'https://open.er-api.com/v6/latest/USD';
const FALLBACK_API_URL = 'https://api.frankfurter.dev/v1/latest?from=USD';
const FETCH_TIMEOUT_MS = 8000;
const DAILY_ALARM_NAME = 'fx-daily-check';

let inFlightPromise = null;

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
    await FXStorage.safeStorageSet({ [FXStorage.KEYS.CACHE]: cacheObj });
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
    await FXStorage.safeStorageSet({ [FXStorage.KEYS.CACHE]: cacheObj });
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

  return false;
});

ensureDailyAlarm();
