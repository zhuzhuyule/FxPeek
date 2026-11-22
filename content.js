'use strict';

// 页面价格识别与换算（内容脚本）
// 1. 自动识别：扫描页面价格，就地挂载折算徽章（支持内联标签跨节点包裹）；
// 2. 划词识别与浮层：选中价格或纯数字就地弹出折算卡片，支持原币种切换（如 ¥ 人民币/日元切换）与全量币种选择；
// 3. 自动同步快捷输入区：划选价格自动写入本地存储，打开插件即可快速回显与进一步操作。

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

const CURRENCY_DICT = {};
ALL_CURRENCIES.forEach(c => { CURRENCY_DICT[c.code] = c; });

const SYMBOL_MAP = {
  '$': 'USD', 'US$': 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'CNY', 'CN¥': 'CNY', 'JP¥': 'JPY', '円': 'JPY',
  'HK$': 'HKD',
  'NT$': 'TWD',
  '₩': 'KRW',
  '₺': 'TRY',
  '₱': 'PHP',
  'E£': 'EGP',
  'CLP$': 'CLP',
  '฿': 'THB',
  'S$': 'SGD',
  'CA$': 'CAD',
  'AU$': 'AUD',
  '₽': 'RUB',
  '₹': 'INR',
  'R$': 'BRL',
  'MX$': 'MXN',
  '₫': 'VND',
  'NZ$': 'NZD'
};

const CODE_OR_NAME_MAP = {};
for (const [code, info] of Object.entries(CURRENCY_DICT)) {
  CODE_OR_NAME_MAP[code.toLowerCase()] = code;
  if (info.name) CODE_OR_NAME_MAP[info.name.toLowerCase()] = code;
  if (info.zh) {
    for (const z of info.zh) CODE_OR_NAME_MAP[z.toLowerCase()] = code;
  }
}
for (const [sym, code] of Object.entries(SYMBOL_MAP)) {
  CODE_OR_NAME_MAP[sym.toLowerCase()] = code;
}

// 页面级环境特征检测
const HOST = (typeof location !== 'undefined' ? location.hostname : '').toLowerCase();
const DOC_LANG = (document.documentElement.lang || '').toLowerCase();
const IS_JA_HOST = HOST.endsWith('.jp') || HOST.includes('amazon.co.jp') || HOST.includes('rakuten.co.jp') || HOST.includes('yahoo.co.jp') || HOST.includes('dmm.com');
const IS_CN_HOST = HOST.endsWith('.cn') || HOST.includes('taobao.com') || HOST.includes('jd.com') || HOST.includes('tmall.com') || HOST.includes('weibo.com') || HOST.includes('bilibili.com');

// 智能判定 ¥ 是日元还是人民币
function detectYenOrYuan(text, contextStr = '', numVal = 0) {
  // 1. 如果明确含有标识
  if (text.includes('JP¥') || text.includes('円') || text.includes('日元') || text.includes('日币')) return 'JPY';
  if (text.includes('CN¥') || text.includes('人民币') || text.includes('元') || text.includes('块')) return 'CNY';

  // 2. 结合上下文与周围文本
  const combinedContext = (contextStr + ' ' + text).toLowerCase();

  // 是否有日文假名（平假名/片假名）
  const hasJapaneseKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(combinedContext);
  // 是否有日文特有电商词汇
  const hasJpWords = /(税込|税抜|送料|価格|本体|ポイント|カート|円)/.test(combinedContext);

  if (hasJapaneseKana || hasJpWords || IS_JA_HOST || DOC_LANG.startsWith('ja')) {
    return 'JPY';
  }

  // 是否包含中文特征
  const hasCnWords = /(包邮|免运费|现价|售价|原价|券后|到手价|人民币|元)/.test(combinedContext);
  if (hasCnWords || IS_CN_HOST || DOC_LANG.startsWith('zh')) {
    return 'CNY';
  }

  // 3. 根据金额特征启发式推断：日元无小数位且基数偏大（如 1000 以上），人民币通常带小数或日常百元内
  if (numVal >= 1000 && Number.isInteger(numVal)) {
    return 'JPY';
  }

  return 'CNY';
}

const SYM_TOKENS = Object.keys(SYMBOL_MAP)
  .sort((a, b) => b.length - a.length)
  .map(s => s.replace(/[$]/g, '\\$'))
  .join('|');

const CODES = Object.keys(CURRENCY_DICT).join('|');

const ZH_NAMES = [
  '土耳其里拉', '菲律宾比索', '阿联酋迪拉姆', '沙特里亚尔', '俄罗斯卢布', '马来西亚林吉特',
  '波兰兹罗提', '澳大利亚元', '新西兰元', '加拿大元', '新加坡元', '巴西雷亚尔', '墨西哥比索',
  '瑞士法郎', '新台币', '印尼卢比', '印度卢比', '智利比索', '埃及镑', '捷克克朗', '以色列新谢克尔',
  '匈牙利福林', '人民币', '美元', '美金', '欧元', '英镑', '日元', '日币', '港币', '港元',
  '台币', '韩元', '韩币', '泰铢', '加元', '澳元', '卢布', '卢比', '越南盾',
  '迪拉姆', '里拉', '比索', '法郎', '令吉', '马币', '纽币', '刀', '镑', '元', '块'
].sort((a, b) => b.length - a.length).join('|');

const NUM_PATTERN = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';

const PRICE_REGEX = new RegExp(
  // 1. 符号在前
  '(?:(' + SYM_TOKENS + ')\\s*' + NUM_PATTERN + '(?![\\d.]))' +
  '|' +
  // 2. 符号在后
  '(?:' + NUM_PATTERN + '(?![\\d.])\\s*(' + SYM_TOKENS + '))' +
  '|' +
  // 3. 英文代码在前 (如 USD 100, EGP 150)
  '(?:\\b(' + CODES + ')\\b\\s*:?\\s*' + NUM_PATTERN + '(?![\\d.]))' +
  '|' +
  // 4. 英文代码在后 (如 100 USD, 150 EGP)
  '(?:' + NUM_PATTERN + '(?![\\d.])\\s*\\b(' + CODES + ')\\b)' +
  '|' +
  // 5. 中文名称在前 (如 美元 100)
  '(?:(' + ZH_NAMES + ')\\s*:?\\s*' + NUM_PATTERN + '(?![\\d.]))' +
  '|' +
  // 6. 中文名称在后 (如 100 美元)
  '(?:' + NUM_PATTERN + '(?![\\d.])\\s*(' + ZH_NAMES + '))',
  'gi'
);

// 纯数字匹配（用于划词手动模式兜底）
const PURE_NUM_REGEX = /^\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*$/;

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

const MAX_BADGES = 300;

let rates = { ...FALLBACK.rates };
let rateDate = FALLBACK.date;
let targetCurrency = 'CNY'; // 默认折算目标币种
let lastUsedCurrency = 'USD'; // 用户上次或默认选取的币种
let autoEnabled = false;
let badgeCount = 0;

function symbolOf(code) {
  const found = CURRENCY_DICT[code];
  return found ? found.symbol : '$';
}

function nameOf(code) {
  const found = CURRENCY_DICT[code];
  return found ? found.name : code;
}

function convertAmount(value, fromCode, toCode) {
  const rFrom = rates[fromCode] || 1.0;
  const rTo = rates[toCode] || 1.0;
  return value * (rTo / rFrom);
}

function fmt(n, digits = 2) {
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function parsePriceFromMatch(m, contextStr = '') {
  let token = null;
  let numStr = null;
  if (m[1] && m[2]) { token = m[1]; numStr = m[2]; }
  else if (m[3] && m[4]) { numStr = m[3]; token = m[4]; }
  else if (m[5] && m[6]) { token = m[5]; numStr = m[6]; }
  else if (m[7] && m[8]) { numStr = m[7]; token = m[8]; }
  else if (m[9] && m[10]) { token = m[9]; numStr = m[10]; }
  else if (m[11] && m[12]) { numStr = m[11]; token = m[12]; }

  if (!token || !numStr) return null;
  const value = parseFloat(numStr.replace(/,/g, ''));
  if (!Number.isFinite(value) || value <= 0) return null;

  let code = CODE_OR_NAME_MAP[token.toLowerCase()];
  let isAmbiguousYen = false;

  if (token === '¥') {
    isAmbiguousYen = true;
    code = detectYenOrYuan(m[0], contextStr, value);
  }

  if (!code || !CURRENCY_DICT[code]) return null;

  return {
    raw: m[0],
    token,
    code,
    name: CURRENCY_DICT[code].name,
    value,
    isAmbiguousYen,
    start: m.index,
    end: m.index + m[0].length
  };
}

function findAllPrices(text, contextStr = '') {
  if (!text || typeof text !== 'string') return [];
  PRICE_REGEX.lastIndex = 0;
  const list = [];
  let m;
  while ((m = PRICE_REGEX.exec(text)) !== null) {
    const info = parsePriceFromMatch(m, contextStr);
    if (info) list.push(info);
    if (m.index === PRICE_REGEX.lastIndex) PRICE_REGEX.lastIndex++;
  }
  return list;
}

function findPrice(text, contextStr = '') {
  const all = findAllPrices(text, contextStr);
  return all.length ? all[0] : null;
}

// ---------- 自动识别与节点挂载 ----------

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT',
  'SELECT', 'OPTION', 'BUTTON', 'IFRAME', 'SVG', 'CODE', 'PRE'
]);

function isSkippableNode(node) {
  let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  while (el) {
    if (el.nodeType === Node.ELEMENT_NODE) {
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (el.isContentEditable) return true;
      if (el.classList && (
        el.classList.contains('fx-price') ||
        el.classList.contains('fx-badge') ||
        el.classList.contains('fx-card')
      )) return true;
    }
    el = el.parentElement;
  }
  return false;
}

function createBadge(code, value) {
  const badge = document.createElement('span');
  badge.className = 'fx-badge';
  badge.dataset.fxCode = code;
  badge.dataset.fxValue = String(value);

  const converted = convertAmount(value, code, targetCurrency);
  const targetSym = symbolOf(targetCurrency);
  const digits = targetCurrency === 'JPY' || targetCurrency === 'KRW' || targetCurrency === 'CLP' || targetCurrency === 'VND' ? 0 : 2;
  badge.textContent = `≈ ${targetSym}${fmt(converted, digits)}`;
  badge.title = `${value} ${code} ≈ ${fmt(converted, digits)} ${targetCurrency}（点击同步至快捷换算）`;

  // 点击徽章也可自动同步至扩展并弹出卡片
  badge.addEventListener('click', (e) => {
    e.stopPropagation();
    syncToPopup(value, code);
    const rect = badge.getBoundingClientRect();
    showDirectCard(rect, {
      raw: `${symbolOf(code)} ${value}`,
      code,
      name: nameOf(code),
      value,
      isAmbiguousYen: code === 'JPY' || code === 'CNY'
    }, `${code} ${value}`);
  });

  return badge;
}

function wrapPricesInTextNode(node) {
  if (badgeCount >= MAX_BADGES) return;
  const text = node.nodeValue;
  if (!text || text.length < 2) return;

  const parentText = node.parentElement ? node.parentElement.textContent : '';
  const matches = findAllPrices(text, parentText);
  if (!matches.length) return;

  const frag = document.createDocumentFragment();
  let last = 0;
  for (const info of matches) {
    if (badgeCount >= MAX_BADGES) break;
    if (info.code === targetCurrency) continue;

    frag.appendChild(document.createTextNode(text.slice(last, info.start)));
    const wrap = document.createElement('span');
    wrap.className = 'fx-price';
    wrap.textContent = info.raw;
    frag.appendChild(wrap);

    const badge = createBadge(info.code, info.value);
    frag.appendChild(badge);
    badgeCount++;
    last = info.end;
  }
  if (last === 0) return;

  frag.appendChild(document.createTextNode(text.slice(last)));
  if (node.parentNode) {
    node.parentNode.replaceChild(frag, node);
  }
}

function scanInlineContainers(root) {
  if (!autoEnabled || badgeCount >= MAX_BADGES) return;

  const candidates = root.querySelectorAll('span, div, p, b, strong, a, em, h1, h2, h3, h4, h5, h6');
  for (const el of candidates) {
    if (badgeCount >= MAX_BADGES) break;
    if (isSkippableNode(el)) continue;
    if (el.dataset.fxProcessed) continue;

    if (el.children.length >= 1 && el.children.length <= 6) {
      const txt = (el.textContent || '').trim();
      if (txt.length >= 2 && txt.length <= 35) {
        if (el.querySelector('.fx-badge')) continue;

        const info = findPrice(txt, el.parentElement ? el.parentElement.textContent : '');
        if (info && info.code !== targetCurrency) {
          if (Math.abs(txt.length - info.raw.length) <= 8) {
            const badge = createBadge(info.code, info.value);
            el.dataset.fxProcessed = 'true';
            el.appendChild(badge);
            badgeCount++;
          }
        }
      }
    }
  }
}

function scanNode(node) {
  if (!autoEnabled) return;

  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      return isSkippableNode(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);

  for (const t of textNodes) {
    if (badgeCount >= MAX_BADGES) break;
    wrapPricesInTextNode(t);
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    scanInlineContainers(node);
  } else if (node === document) {
    scanInlineContainers(document.body);
  }
}

let scanTimer = null;
function scheduleScan() {
  if (scanTimer !== null) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    if (autoEnabled && document.body) scanNode(document.body);
  }, 400);
}

const observer = new MutationObserver((mutations) => {
  if (!autoEnabled) return;
  for (const m of mutations) {
    if (m.type === 'characterData') {
      scheduleScan();
      return;
    }
    for (const n of m.addedNodes) {
      if (n.nodeType === Node.TEXT_NODE || n.nodeType === Node.ELEMENT_NODE) {
        scheduleScan();
        return;
      }
    }
  }
});

function clearBadges() {
  document.querySelectorAll('.fx-badge').forEach((b) => b.remove());
  document.querySelectorAll('[data-fx-processed]').forEach((el) => {
    delete el.dataset.fxProcessed;
  });
  document.querySelectorAll('.fx-price').forEach((s) => {
    const parent = s.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(s.textContent), s);
    parent.normalize();
  });
  badgeCount = 0;
}

function refreshBadges() {
  document.querySelectorAll('.fx-badge').forEach((b) => {
    const code = b.dataset.fxCode;
    const value = parseFloat(b.dataset.fxValue);
    if (code && Number.isFinite(value)) {
      if (code === targetCurrency) {
        b.remove();
        return;
      }
      const converted = convertAmount(value, code, targetCurrency);
      const targetSym = symbolOf(targetCurrency);
      const digits = targetCurrency === 'JPY' || targetCurrency === 'KRW' || targetCurrency === 'CLP' || targetCurrency === 'VND' ? 0 : 2;
      b.textContent = `≈ ${targetSym}${fmt(converted, digits)}`;
      b.title = `${value} ${code} ≈ ${fmt(converted, digits)} ${targetCurrency}`;
    }
  });
}

// ---------- 选区价格自动同步至插件存储 ----------

function syncToPopup(amount, curCode) {
  lastUsedCurrency = curCode;
  chrome.storage.local.set({
    'fx-last': {
      amount,
      currency: curCode,
      timestamp: Date.now()
    }
  });
}

// ---------- 划选即刻弹窗（包含智能切换与全币种手动模式） ----------

let selCard = null;

function hideSelUI() {
  if (selCard) {
    selCard.remove();
    selCard = null;
  }
}

function clampPos(x, y, w, h) {
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(8, window.innerHeight - h - 8);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}

function handleSelection() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
    hideSelUI();
    return;
  }
  const text = sel.toString().trim();
  if (!text || text.length > 100) {
    hideSelUI();
    return;
  }

  // 获取选区所在的父级容器上下文文本
  let contextStr = '';
  try {
    const container = sel.getRangeAt(0).commonAncestorContainer;
    contextStr = container.nodeType === Node.TEXT_NODE ? (container.parentElement ? container.parentElement.textContent : '') : container.textContent;
  } catch (e) {}

  let info = findPrice(text, contextStr);
  let isManualMode = false;

  // 如果没有识别到明确的币种符号，但划选的是纯数字，启动手动兜底模式！
  if (!info) {
    const pureNumMatch = text.match(PURE_NUM_REGEX);
    if (pureNumMatch) {
      const val = parseFloat(pureNumMatch[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0) {
        isManualMode = true;
        info = {
          raw: pureNumMatch[1],
          token: '',
          code: lastUsedCurrency || 'USD',
          name: nameOf(lastUsedCurrency || 'USD'),
          value: val,
          isAmbiguousYen: false,
          isManual: true
        };
      }
    }
  }

  if (!info) {
    hideSelUI();
    return;
  }

  if (selCard && selCard.dataset.fxText === text) return;

  const rect = sel.getRangeAt(0).getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    hideSelUI();
    return;
  }

  // 划选成功，立即自动同步至插件快捷输入区！
  syncToPopup(info.value, info.code);

  showDirectCard(rect, info, text);
}

function showDirectCard(rect, info, selText) {
  hideSelUI();

  let activeCode = info.code;

  const card = document.createElement('div');
  card.className = 'fx-card';
  card.dataset.fxText = selText;

  // 1. 顶部 Header
  const header = document.createElement('div');
  header.className = 'fx-card-header';

  const origBox = document.createElement('div');
  origBox.className = 'fx-card-orig';
  origBox.innerHTML = `<span>原价：${info.raw}</span><span class="fx-sync-tag">已同步弹窗</span>`;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'fx-card-close';
  closeBtn.textContent = '✕';
  closeBtn.title = '关闭';
  closeBtn.addEventListener('click', hideSelUI);

  header.appendChild(origBox);
  header.appendChild(closeBtn);

  // 2. 币种快速切换栏（针对 ¥ 人民币/日元 或 手动全币种选择）
  const switchRow = document.createElement('div');
  switchRow.className = 'fx-cur-switcher-row';

  // 如果原本是羊角符 ¥，或者手动模式，特别提供 人民币 / 日元 两态直观按钮
  let cnyBtn, jpyBtn;
  if (info.isAmbiguousYen || info.isManual || activeCode === 'CNY' || activeCode === 'JPY') {
    cnyBtn = document.createElement('button');
    cnyBtn.type = 'button';
    cnyBtn.className = `fx-cur-switch-btn ${activeCode === 'CNY' ? 'active' : ''}`;
    cnyBtn.textContent = '¥ 人民币 (CNY)';

    jpyBtn = document.createElement('button');
    jpyBtn.type = 'button';
    jpyBtn.className = `fx-cur-switch-btn ${activeCode === 'JPY' ? 'active' : ''}`;
    jpyBtn.textContent = '¥ 日元 (JPY)';

    cnyBtn.addEventListener('click', () => updateActiveCurrency('CNY'));
    jpyBtn.addEventListener('click', () => updateActiveCurrency('JPY'));

    switchRow.appendChild(cnyBtn);
    switchRow.appendChild(jpyBtn);
  }

  // 全量币种下拉菜单（35 种）
  const curSelect = document.createElement('select');
  curSelect.className = 'fx-cur-select';
  for (const c of ALL_CURRENCIES) {
    const opt = document.createElement('option');
    opt.value = c.code;
    opt.textContent = `${c.code} ${c.symbol} ${c.name}`;
    if (c.code === activeCode) opt.selected = true;
    curSelect.appendChild(opt);
  }
  curSelect.addEventListener('change', (e) => {
    updateActiveCurrency(e.target.value);
  });
  switchRow.appendChild(curSelect);

  // 3. 主金额展示区域
  const main = document.createElement('div');
  main.className = 'fx-card-main';

  // 4. 汇率小字说明
  const sub = document.createElement('div');
  sub.className = 'fx-card-sub';

  // 5. 底部操作栏（复制与快捷提示）
  const actions = document.createElement('div');
  actions.className = 'fx-card-actions';

  const hint = document.createElement('span');
  hint.className = 'fx-card-hint';
  hint.textContent = '点按工具栏插件可直接计算';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'fx-copy-btn';
  copyBtn.textContent = '复制金额';

  actions.appendChild(hint);
  actions.appendChild(copyBtn);

  card.appendChild(header);
  card.appendChild(switchRow);
  card.appendChild(main);
  card.appendChild(sub);
  card.appendChild(actions);

  // 动态重算与更新渲染
  function renderCardView() {
    const converted = convertAmount(info.value, activeCode, targetCurrency);
    const targetSym = symbolOf(targetCurrency);
    const targetName = nameOf(targetCurrency);
    const digits = targetCurrency === 'JPY' || targetCurrency === 'KRW' || targetCurrency === 'CLP' || targetCurrency === 'VND' ? 0 : 2;
    const formattedVal = fmt(converted, digits);

    main.textContent = `≈ ${targetSym} ${formattedVal}`;
    const unitRate = convertAmount(1, activeCode, targetCurrency);
    const rateDigits = unitRate < 0.1 ? 4 : 2;
    sub.textContent = `1 ${activeCode} ≈ ${fmt(unitRate, rateDigits)} ${targetCurrency} (${targetName}) · ${rateDate}`;

    if (cnyBtn) cnyBtn.classList.toggle('active', activeCode === 'CNY');
    if (jpyBtn) jpyBtn.classList.toggle('active', activeCode === 'JPY');
    curSelect.value = activeCode;

    copyBtn.onclick = () => {
      navigator.clipboard.writeText(formattedVal).then(() => {
        copyBtn.textContent = '已复制！';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.textContent = '复制金额';
          copyBtn.classList.remove('copied');
        }, 1500);
      });
    };
  }

  function updateActiveCurrency(newCode) {
    activeCode = newCode;
    syncToPopup(info.value, activeCode);
    renderCardView();
  }

  renderCardView();

  let top = rect.bottom + 8;
  if (top + 140 > window.innerHeight) {
    top = Math.max(8, rect.top - 146);
  }
  const pos = clampPos(rect.left, top, 260, 140);
  card.style.left = pos.x + 'px';
  card.style.top = pos.y + 'px';

  document.body.appendChild(card);
  selCard = card;
}

document.addEventListener('mouseup', () => setTimeout(handleSelection, 50));
document.addEventListener('mousedown', (e) => {
  if (selCard && selCard.contains(e.target)) return;
  hideSelUI();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideSelUI();
});

// ---------- 初始化与存储监听 ----------

async function init() {
  try {
    const stored = await chrome.storage.local.get([
      'fx-cache',
      'fx-last',
      'fx-page-auto',
      'fx-target-currency'
    ]) || {};

    const cache = stored['fx-cache'];
    if (cache && cache.rates) {
      rates = { ...FALLBACK.rates, ...cache.rates };
      rateDate = cache.date || FALLBACK.date;
    }
    if (stored['fx-target-currency']) {
      targetCurrency = stored['fx-target-currency'];
    }
    if (stored['fx-last'] && stored['fx-last'].currency) {
      lastUsedCurrency = stored['fx-last'].currency;
    }
    autoEnabled = stored['fx-page-auto'] === true;
  } catch (e) {}

  if (autoEnabled && document.body) {
    scanNode(document.body);
  }
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;

    if (changes['fx-cache'] && changes['fx-cache'].newValue) {
      const c = changes['fx-cache'].newValue;
      if (c.rates) {
        rates = { ...FALLBACK.rates, ...c.rates };
        rateDate = c.date || rateDate;
        refreshBadges();
      }
    }

    if (changes['fx-target-currency'] && changes['fx-target-currency'].newValue) {
      targetCurrency = changes['fx-target-currency'].newValue;
      clearBadges();
      if (autoEnabled && document.body) {
        scanNode(document.body);
      }
    }

    if (changes['fx-last'] && changes['fx-last'].newValue) {
      if (changes['fx-last'].newValue.currency) {
        lastUsedCurrency = changes['fx-last'].newValue.currency;
      }
    }

    if (changes['fx-page-auto'] !== undefined) {
      const on = changes['fx-page-auto'].newValue === true;
      if (on && !autoEnabled) {
        autoEnabled = true;
        if (document.body) scanNode(document.body);
      } else if (!on && autoEnabled) {
        autoEnabled = false;
        clearBadges();
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
