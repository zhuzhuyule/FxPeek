'use strict';

const ALL_CURRENCIES = [
  { code: 'CNY', symbol: '¥', name: '人民币', zh: ['人民币', '元', '块', 'CNY', 'RMB'] },
  { code: 'USD', symbol: '$', name: '美元', zh: ['美元', '美金', '刀', 'USD', 'US$'] },
  { code: 'EUR', symbol: '€', name: '欧元', zh: ['欧元', 'EUR', '欧'] },
  { code: 'JPY', symbol: '¥', name: '日元', zh: ['日元', '日币', '円', 'JPY', 'JP¥'] },
  { code: 'GBP', symbol: '£', name: '英镑', zh: ['英镑', '镑', 'GBP'] },
  { code: 'HKD', symbol: 'HK$', name: '港币', zh: ['港币', '港元', 'HKD', 'HK$'] },
  { code: 'TWD', symbol: 'NT$', name: '新台币', zh: ['新台币', '台币', 'TWD', 'NT$'] },
  { code: 'KRW', symbol: '₩', name: '韩元', zh: ['韩元', '韩币', 'KRW'] },
  { code: 'TRY', symbol: '₺', name: '土耳其里拉', zh: ['土耳其里拉', '里拉', 'TRY', 'TL'] },
  { code: 'EGP', symbol: 'E£', name: '埃及镑', zh: ['埃及镑', 'EGP'] },
  { code: 'CLP', symbol: 'CLP$', name: '智利比索', zh: ['智利比索', 'CLP'] },
  { code: 'PHP', symbol: '₱', name: '菲律宾比索', zh: ['菲律宾比索', 'PHP'] },
  { code: 'THB', symbol: '฿', name: '泰铢', zh: ['泰铢', 'THB'] },
  { code: 'SGD', symbol: 'S$', name: '新加坡元', zh: ['新加坡元', '新币', 'SGD', 'S$'] },
  { code: 'CAD', symbol: 'CA$', name: '加元', zh: ['加元', '加拿大元', 'CAD', 'CA$'] },
  { code: 'AUD', symbol: 'AU$', name: '澳元', zh: ['澳元', '澳大利亚元', 'AUD', 'AU$'] },
  { code: 'RUB', symbol: '₽', name: '俄罗斯卢布', zh: ['俄罗斯卢布', '卢布', 'RUB'] },
  { code: 'INR', symbol: '₹', name: '印度卢比', zh: ['印度卢比', '卢比', 'INR'] },
  { code: 'BRL', symbol: 'R$', name: '巴西雷亚尔', zh: ['巴西雷亚尔', '雷亚尔', 'BRL'] },
  { code: 'MXN', symbol: 'MX$', name: '墨西哥比索', zh: ['墨西哥比索', 'MXN'] },
  { code: 'VND', symbol: '₫', name: '越南盾', zh: ['越南盾', 'VND'] },
  { code: 'AED', symbol: 'AED', name: '阿联酋迪拉姆', zh: ['阿联酋迪拉姆', '迪拉姆', 'AED'] },
  { code: 'SAR', symbol: 'SAR', name: '沙特里亚尔', zh: ['沙特里亚尔', 'SAR'] },
  { code: 'CHF', symbol: 'CHF', name: '瑞士法郎', zh: ['瑞士法郎', '法郎', 'CHF'] },
  { code: 'SEK', symbol: 'kr', name: '瑞典克朗', zh: ['瑞典克朗', 'SEK'] },
  { code: 'NOK', symbol: 'kr', name: '挪威克朗', zh: ['挪威克朗', 'NOK'] },
  { code: 'DKK', symbol: 'kr', name: '丹麦克朗', zh: ['丹麦克朗', 'DKK'] },
  { code: 'NZD', symbol: 'NZ$', name: '新西兰元', zh: ['新西兰元', '纽币', 'NZD'] },
  { code: 'IDR', symbol: 'Rp', name: '印尼卢比', zh: ['印尼卢比', '盾', 'IDR'] },
  { code: 'MYR', symbol: 'RM', name: '马来西亚林吉特', zh: ['马来西亚林吉特', '林吉特', '令吉', '马币', 'MYR'] },
  { code: 'ZAR', symbol: 'R', name: '南非兰特', zh: ['南非兰特', '兰特', 'ZAR'] },
  { code: 'PLN', symbol: 'zł', name: '波兰兹罗提', zh: ['波兰兹罗提', 'PLN'] },
  { code: 'CZK', symbol: 'Kč', name: '捷克克朗', zh: ['捷克克朗', 'CZK'] },
  { code: 'ILS', symbol: '₪', name: '以色列新谢克尔', zh: ['以色列新谢克尔', 'ILS'] },
  { code: 'HUF', symbol: 'Ft', name: '匈牙利福林', zh: ['匈牙利福林', 'HUF'] }
];

// 高频常用快捷币种
const POPULAR_CODES = ['USD', 'EUR', 'JPY', 'GBP', 'HKD', 'TRY', 'EGP', 'CLP', 'PHP', 'THB', 'CNY'];

// 内置备用基准汇率（以 1 USD 为基准）
const FALLBACK = {
  date: '2026-11-20',
  fetchedAt: Date.now(),
  rates: {
    USD: 1.0,
    CNY: 7.24,
    EUR: 0.95,
    GBP: 0.79,
    JPY: 154.5,
    HKD: 7.78,
    TRY: 34.5,
    EGP: 49.6,
    CLP: 975.0,
    PHP: 58.8,
    THB: 34.8,
    KRW: 1390.0,
    SGD: 1.34,
    CAD: 1.40,
    AUD: 1.54,
    BRL: 5.75,
    INR: 84.4,
    RUB: 100.0,
    MXN: 20.3,
    CHF: 0.88,
    SEK: 11.0,
    NOK: 11.0,
    DKK: 7.1,
    NZD: 1.70,
    PLN: 4.1,
    ZAR: 18.1,
    TWD: 32.5,
    VND: 25400.0,
    AED: 3.67,
    SAR: 3.75,
    IDR: 15900.0,
    MYR: 4.45,
    CZK: 24.2,
    ILS: 3.70,
    HUF: 388.0
  }
};

const API_URL = 'https://api.frankfurter.dev/v1/latest?from=USD';
const COMMON_AMOUNTS = [5, 10, 20, 50, 100, 200, 500, 1000];

const $ = (id) => document.getElementById(id);

let rates = { ...FALLBACK.rates };
let rateDate = FALLBACK.date;
let rateFetchedAt = FALLBACK.fetchedAt;
let rateSource = 'fallback'; // 'live' | 'cache' | 'fallback'
let currency = 'USD'; // 当前源币种
let targetCurrency = 'CNY'; // 默认折算目标币种
let amount = 100;
let ratesSearchKeyword = '';

function findCur(code) {
  return ALL_CURRENCIES.find((c) => c.code === code) || { code, symbol: code, name: code };
}

function symbolOf(code) {
  return findCur(code).symbol;
}

function nameOf(code) {
  return findCur(code).name;
}

function getExchangeRate(fromCode, toCode) {
  const rFrom = rates[fromCode] || 1.0;
  const rTo = rates[toCode] || 1.0;
  return rTo / rFrom;
}

function fmt(n, digits = 2) {
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function renderStatus() {
  const elStatus = $('statusLine');
  const elTime = $('cacheTimeLine');
  const timeStr = formatTime(rateFetchedAt);

  if (rateSource === 'live') {
    elStatus.textContent = `实时汇率（参考日: ${rateDate}）· 刚刚更新`;
    elTime.textContent = `汇率更新于：${timeStr} (参考日: ${rateDate})`;
  } else if (rateSource === 'cache') {
    elStatus.textContent = `使用本地缓存汇率（参考日: ${rateDate}）`;
    elTime.textContent = `缓存记录于：${timeStr} (参考日: ${rateDate})`;
  } else {
    elStatus.textContent = `离线状态：使用内置备用汇率`;
    elTime.textContent = `内置基准汇率（基准日: ${rateDate}）`;
  }
}

function renderRatesList() {
  const ul = $('ratesList');
  ul.innerHTML = '';
  const targetSym = symbolOf(targetCurrency);
  const kw = ratesSearchKeyword.toLowerCase().trim();

  const filtered = ALL_CURRENCIES.filter((c) => {
    if (!kw) return true;
    return (
      c.code.toLowerCase().includes(kw) ||
      c.name.toLowerCase().includes(kw) ||
      (c.zh && c.zh.some((z) => z.toLowerCase().includes(kw)))
    );
  });

  if (!filtered.length) {
    const emptyLi = document.createElement('li');
    emptyLi.style.justifyContent = 'center';
    emptyLi.style.color = '#9ca3af';
    emptyLi.textContent = '无匹配币种';
    ul.appendChild(emptyLi);
    return;
  }

  for (const c of filtered) {
    if (c.code === targetCurrency) continue;
    const unitRate = getExchangeRate(c.code, targetCurrency);
    const li = document.createElement('li');

    const left = document.createElement('span');
    left.className = 'rl-code';
    left.textContent = `${c.code} ${c.symbol} ${c.name}`;

    const right = document.createElement('span');
    right.className = 'rl-val';
    const d1 = unitRate < 0.1 ? 4 : 2;
    right.textContent = `1 = ${targetSym}${fmt(unitRate, d1)} · 100 = ${targetSym}${fmt(unitRate * 100, 2)}`;

    li.appendChild(left);
    li.appendChild(right);
    ul.appendChild(li);
  }
}

function render() {
  // 同步源币种下拉框选择
  $('sourceCurSelect').value = currency;
  const targetSym = symbolOf(targetCurrency);
  const targetName = nameOf(targetCurrency);
  $('resultLabel').textContent = `折算结果（约合 ${targetName} ${targetCurrency}）`;

  const v = parseFloat($('amountInput').value);
  if (Number.isFinite(v) && v >= 0) {
    const converted = v * getExchangeRate(currency, targetCurrency);
    const digits = targetCurrency === 'JPY' || targetCurrency === 'KRW' || targetCurrency === 'CLP' || targetCurrency === 'VND' ? 0 : 2;
    $('resultValue').textContent = `${targetSym} ${fmt(converted, digits)}`;
  } else {
    $('resultValue').textContent = '—';
  }

  const oneRate = getExchangeRate(currency, targetCurrency);
  const rateDigits = oneRate < 0.1 ? 4 : 2;
  $('rateLine').textContent = `1 ${currency} ≈ ${fmt(oneRate, rateDigits)} ${targetCurrency} (${targetName})`;

  document.querySelectorAll('.pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.code === currency);
  });
  document.querySelectorAll('.chip').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.amount) === amount);
  });

  renderStatus();
  renderRatesList();
}

function saveState() {
  chrome.storage.local.set({
    'fx-last': { amount, currency, timestamp: Date.now() },
    'fx-target-currency': targetCurrency
  });
}

function initCurSelectors() {
  // 目标币种选择框
  const targetSelect = $('targetCurSelect');
  targetSelect.innerHTML = '';
  // 默认推荐折算目标置顶
  const priorityCodes = ['CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'SGD', 'AUD', 'CAD'];
  for (const code of priorityCodes) {
    const c = findCur(code);
    const opt = document.createElement('option');
    opt.value = c.code;
    opt.textContent = `${c.name} ${c.code} (${c.symbol})`;
    targetSelect.appendChild(opt);
  }

  // 源币种选择框（涵盖全部 35 种）
  const sourceSelect = $('sourceCurSelect');
  sourceSelect.innerHTML = '';
  for (const c of ALL_CURRENCIES) {
    const opt = document.createElement('option');
    opt.value = c.code;
    opt.textContent = `${c.code} ${c.symbol} ${c.name}`;
    sourceSelect.appendChild(opt);
  }
}

function buildPills() {
  const box = $('currencyPills');
  box.innerHTML = '';
  for (const code of POPULAR_CODES) {
    const c = findCur(code);
    const btn = document.createElement('button');
    btn.className = 'pill';
    btn.dataset.code = c.code;
    btn.textContent = `${c.code} ${c.symbol}`;
    btn.title = c.name;
    btn.addEventListener('click', () => {
      currency = c.code;
      saveState();
      render();
    });
    box.appendChild(btn);
  }
}

function buildChips() {
  const box = $('amountChips');
  box.innerHTML = '';
  for (const n of COMMON_AMOUNTS) {
    const btn = document.createElement('button');
    btn.className = 'chip';
    btn.dataset.amount = String(n);
    btn.textContent = String(n);
    btn.addEventListener('click', () => {
      amount = n;
      $('amountInput').value = String(n);
      saveState();
      render();
    });
    box.appendChild(btn);
  }
}

async function fetchRates() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(API_URL, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || !data.rates) throw new Error('bad payload');

    rates = {
      ...FALLBACK.rates,
      ...data.rates,
      USD: 1.0
    };
    rateDate = data.date || FALLBACK.date;
    rateFetchedAt = Date.now();
    rateSource = 'live';

    chrome.storage.local.set({
      'fx-cache': { date: rateDate, rates, fetchedAt: rateFetchedAt },
    });
    render();
  } catch (e) {
    render();
  }
}

function bindEvents() {
  $('amountInput').addEventListener('input', () => {
    const v = parseFloat($('amountInput').value);
    if (Number.isFinite(v)) {
      amount = v;
      saveState();
    }
    render();
  });

  $('sourceCurSelect').addEventListener('change', (e) => {
    currency = e.target.value;
    saveState();
    render();
  });

  $('refreshBtn').addEventListener('click', () => {
    $('statusLine').textContent = '正在刷新最新汇率…';
    fetchRates();
  });

  $('targetCurSelect').addEventListener('change', (e) => {
    targetCurrency = e.target.value;
    saveState();
    render();
  });

  $('tabConvert').addEventListener('click', () => {
    $('tabConvert').classList.add('active');
    $('tabRates').classList.remove('active');
    $('viewConvert').hidden = false;
    $('viewRates').hidden = true;
  });

  $('tabRates').addEventListener('click', () => {
    $('tabRates').classList.add('active');
    $('tabConvert').classList.remove('active');
    $('viewRates').hidden = false;
    $('viewConvert').hidden = true;
  });

  $('ratesSearchInput').addEventListener('input', (e) => {
    ratesSearchKeyword = e.target.value;
    renderRatesList();
  });

  $('pageAutoToggle').addEventListener('change', (e) => {
    chrome.storage.local.set({ 'fx-page-auto': e.target.checked });
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  initCurSelectors();
  buildPills();
  buildChips();
  bindEvents();

  let stored = {};
  try {
    stored = await chrome.storage.local.get([
      'fx-cache',
      'fx-last',
      'fx-page-auto',
      'fx-target-currency'
    ]) || {};

    const cache = stored['fx-cache'];
    if (cache && cache.rates) {
      rates = { ...FALLBACK.rates, ...cache.rates };
      rateDate = cache.date || FALLBACK.date;
      rateFetchedAt = cache.fetchedAt || Date.now();
      rateSource = 'cache';
    }

    if (stored['fx-target-currency']) {
      targetCurrency = stored['fx-target-currency'];
    }

    const last = stored['fx-last'];
    if (last) {
      if (last.currency && ALL_CURRENCIES.some((c) => c.code === last.currency)) {
        currency = last.currency;
      }
      if (typeof last.amount === 'number' && Number.isFinite(last.amount)) {
        amount = last.amount;
      }
      // 如果是最近 60 秒内由网页选区同步写入的，展示友好同步徽章
      if (last.timestamp && Date.now() - last.timestamp < 60000) {
        const notice = $('syncNotice');
        if (notice) {
          notice.style.display = 'inline-block';
          setTimeout(() => { notice.style.display = 'none'; }, 3000);
        }
      }
    }
  } catch (e) {
    // 容错处理
  }

  $('pageAutoToggle').checked = stored['fx-page-auto'] === true;
  $('targetCurSelect').value = targetCurrency;
  $('amountInput').value = String(amount);
  $('sourceCurSelect').value = currency;

  render();
  fetchRates();
});
