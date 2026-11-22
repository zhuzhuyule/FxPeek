(function (root) {
  'use strict';

  /**
   * 35 种全球货币完整元数据（严格对齐 UX 规范 §4.2 与 DIAG-08/09/11）
   * - symbol: 全端前置高亮徽章符号（CNY 强制 CN¥、JPY 强制 JP¥，绝不渲染裸 ¥）
   * - symSize: 固定宽徽章阶梯字号档位（1/2/3/4 字符 -> 12/11/10/9.5px）
   * - flag: Unicode 国旗 Emoji
   * - regionCode: ISO 3166-1 alpha-2（用于 Windows 非 <select> 兜底微徽标）
   * - decimals: JPY/KRW/CLP/VND 为 0，其余为 2
   * - zh: 中文全称/别名（用于搜索与前/后置词表自动编译）
   * - zhUnitPostfix: 仅允许后置的单字口语单位（严禁前置，走严格词法边界过滤）
   */
  const ALL_CURRENCIES = [
    { code: 'CNY', symbol: 'CN¥', symSize: '10px', flag: '🇨🇳', regionCode: 'CN', name: '人民币', decimals: 2, popular: true, zh: ['人民币', 'RMB'], zhUnitPostfix: ['元', '块'] },
    { code: 'USD', symbol: '$', symSize: '12px', flag: '🇺🇸', regionCode: 'US', name: '美元', decimals: 2, popular: true, zh: ['美元', '美金'], zhUnitPostfix: ['刀'] },
    { code: 'EUR', symbol: '€', symSize: '12px', flag: '🇪🇺', regionCode: 'EU', name: '欧元', decimals: 2, popular: true, zh: ['欧元'], zhUnitPostfix: ['欧'] },
    { code: 'JPY', symbol: 'JP¥', symSize: '10px', flag: '🇯🇵', regionCode: 'JP', name: '日元', decimals: 0, popular: true, zh: ['日元', '日币'], zhUnitPostfix: ['円'] },
    { code: 'GBP', symbol: '£', symSize: '12px', flag: '🇬🇧', regionCode: 'GB', name: '英镑', decimals: 2, popular: true, zh: ['英镑'], zhUnitPostfix: ['镑'] },
    { code: 'HKD', symbol: 'HK$', symSize: '10px', flag: '🇭🇰', regionCode: 'HK', name: '港币', decimals: 2, popular: true, zh: ['港币', '港元'], zhUnitPostfix: [] },
    { code: 'TWD', symbol: 'NT$', symSize: '10px', flag: '🇹🇼', regionCode: 'TW', name: '新台币', decimals: 2, popular: false, zh: ['新台币', '台币'], zhUnitPostfix: [] },
    { code: 'KRW', symbol: '₩', symSize: '12px', flag: '🇰🇷', regionCode: 'KR', name: '韩元', decimals: 0, popular: false, zh: ['韩元', '韩币'], zhUnitPostfix: [] },
    { code: 'TRY', symbol: '₺', symSize: '12px', flag: '🇹🇷', regionCode: 'TR', name: '土耳其里拉', decimals: 2, popular: true, zh: ['土耳其里拉', '里拉'], zhUnitPostfix: [] },
    { code: 'EGP', symbol: 'E£', symSize: '11px', flag: '🇪🇬', regionCode: 'EG', name: '埃及镑', decimals: 2, popular: true, zh: ['埃及镑'], zhUnitPostfix: [] },
    { code: 'CLP', symbol: 'CLP$', symSize: '9.5px', flag: '🇨🇱', regionCode: 'CL', name: '智利比索', decimals: 0, popular: true, zh: ['智利比索'], zhUnitPostfix: [] },
    { code: 'PHP', symbol: '₱', symSize: '12px', flag: '🇵🇭', regionCode: 'PH', name: '菲律宾比索', decimals: 2, popular: true, zh: ['菲律宾比索'], zhUnitPostfix: [] },
    { code: 'THB', symbol: '฿', symSize: '12px', flag: '🇹🇭', regionCode: 'TH', name: '泰铢', decimals: 2, popular: true, zh: ['泰铢'], zhUnitPostfix: [] },
    { code: 'SGD', symbol: 'S$', symSize: '11px', flag: '🇸🇬', regionCode: 'SG', name: '新加坡元', decimals: 2, popular: false, zh: ['新加坡元', '新币'], zhUnitPostfix: [] },
    { code: 'CAD', symbol: 'CA$', symSize: '10px', flag: '🇨🇦', regionCode: 'CA', name: '加元', decimals: 2, popular: false, zh: ['加元', '加拿大元'], zhUnitPostfix: [] },
    { code: 'AUD', symbol: 'AU$', symSize: '10px', flag: '🇦🇺', regionCode: 'AU', name: '澳元', decimals: 2, popular: false, zh: ['澳元', '澳大利亚元'], zhUnitPostfix: [] },
    { code: 'RUB', symbol: '₽', symSize: '12px', flag: '🇷🇺', regionCode: 'RU', name: '俄罗斯卢布', decimals: 2, popular: false, zh: ['俄罗斯卢布', '卢布'], zhUnitPostfix: [] },
    { code: 'INR', symbol: '₹', symSize: '12px', flag: '🇮🇳', regionCode: 'IN', name: '印度卢比', decimals: 2, popular: false, zh: ['印度卢比', '卢比'], zhUnitPostfix: [] },
    { code: 'BRL', symbol: 'R$', symSize: '11px', flag: '🇧🇷', regionCode: 'BR', name: '巴西雷亚尔', decimals: 2, popular: false, zh: ['巴西雷亚尔', '雷亚尔'], zhUnitPostfix: [] },
    { code: 'MXN', symbol: 'MX$', symSize: '10px', flag: '🇲🇽', regionCode: 'MX', name: '墨西哥比索', decimals: 2, popular: false, zh: ['墨西哥比索'], zhUnitPostfix: [] },
    { code: 'VND', symbol: '₫', symSize: '12px', flag: '🇻🇳', regionCode: 'VN', name: '越南盾', decimals: 0, popular: false, zh: ['越南盾'], zhUnitPostfix: [] },
    { code: 'AED', symbol: 'AED', symSize: '10px', flag: '🇦🇪', regionCode: 'AE', name: '阿联酋迪拉姆', decimals: 2, popular: false, zh: ['阿联酋迪拉姆', '迪拉姆'], zhUnitPostfix: [] },
    { code: 'SAR', symbol: 'SAR', symSize: '10px', flag: '🇸🇦', regionCode: 'SA', name: '沙特里亚尔', decimals: 2, popular: false, zh: ['沙特里亚尔'], zhUnitPostfix: [] },
    { code: 'CHF', symbol: 'CHF', symSize: '10px', flag: '🇨🇭', regionCode: 'CH', name: '瑞士法郎', decimals: 2, popular: false, zh: ['瑞士法郎', '法郎'], zhUnitPostfix: [] },
    { code: 'SEK', symbol: 'kr', symSize: '11px', flag: '🇸🇪', regionCode: 'SE', name: '瑞典克朗', decimals: 2, popular: false, zh: ['瑞典克朗'], zhUnitPostfix: [] },
    { code: 'NOK', symbol: 'kr', symSize: '11px', flag: '🇳🇴', regionCode: 'NO', name: '挪威克朗', decimals: 2, popular: false, zh: ['挪威克朗'], zhUnitPostfix: [] },
    { code: 'DKK', symbol: 'kr', symSize: '11px', flag: '🇩🇰', regionCode: 'DK', name: '丹麦克朗', decimals: 2, popular: false, zh: ['丹麦克朗'], zhUnitPostfix: [] },
    { code: 'NZD', symbol: 'NZ$', symSize: '10px', flag: '🇳🇿', regionCode: 'NZ', name: '新西兰元', decimals: 2, popular: false, zh: ['新西兰元', '纽币'], zhUnitPostfix: [] },
    { code: 'IDR', symbol: 'Rp', symSize: '11px', flag: '🇮🇩', regionCode: 'ID', name: '印尼卢比', decimals: 2, popular: false, zh: ['印尼卢比'], zhUnitPostfix: [] },
    { code: 'MYR', symbol: 'RM', symSize: '11px', flag: '🇲🇾', regionCode: 'MY', name: '马来西亚林吉特', decimals: 2, popular: false, zh: ['马来西亚林吉特', '林吉特', '令吉', '马币'], zhUnitPostfix: [] },
    { code: 'ZAR', symbol: 'R', symSize: '12px', flag: '🇿🇦', regionCode: 'ZA', name: '南非兰特', decimals: 2, popular: false, zh: ['南非兰特', '兰特'], zhUnitPostfix: [] },
    { code: 'PLN', symbol: 'zł', symSize: '11px', flag: '🇵🇱', regionCode: 'PL', name: '波兰兹罗提', decimals: 2, popular: false, zh: ['波兰兹罗提'], zhUnitPostfix: [] },
    { code: 'CZK', symbol: 'Kč', symSize: '11px', flag: '🇨🇿', regionCode: 'CZ', name: '捷克克朗', decimals: 2, popular: false, zh: ['捷克克朗'], zhUnitPostfix: [] },
    { code: 'ILS', symbol: '₪', symSize: '12px', flag: '🇮🇱', regionCode: 'IL', name: '以色列新谢克尔', decimals: 2, popular: false, zh: ['以色列新谢克尔'], zhUnitPostfix: [] },
    { code: 'HUF', symbol: 'Ft', symSize: '11px', flag: '🇭🇺', regionCode: 'HU', name: '匈牙利福林', decimals: 2, popular: false, zh: ['匈牙利福林'], zhUnitPostfix: [] }
  ];

  // 11 个高频快捷币种（配合第 12 格「地球图标 + 全部 35 ▾」组成 3×4 满格矩阵）
  const POPULAR_CODES = ['USD', 'EUR', 'JPY', 'GBP', 'HKD', 'TRY', 'EGP', 'CLP', 'PHP', 'THB', 'CNY'];

  // 9 个置顶推荐目标币种
  const PRIORITY_TARGET_CODES = ['CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'SGD', 'AUD', 'CAD'];

  // 默认 8 项常用价
  const DEFAULT_COMMON_AMOUNTS = [5, 10, 20, 50, 100, 200, 500, 1000];

  // 内置备用基准汇率（以 1 USD 为基准，全量覆盖 35 币种）
  const FALLBACK = {
    date: '2026-11-20',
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

  const CURRENCY_DICT = Object.create(null);
  for (let i = 0; i < ALL_CURRENCIES.length; i++) {
    const c = ALL_CURRENCIES[i];
    CURRENCY_DICT[c.code] = c;
  }

  function isValidCurrency(code) {
    return typeof code === 'string' && Object.prototype.hasOwnProperty.call(CURRENCY_DICT, code);
  }

  function findCurrency(code) {
    if (isValidCurrency(code)) return CURRENCY_DICT[code];
    return {
      code: String(code || 'USD'),
      symbol: String(code || '$'),
      symSize: '10px',
      flag: '🌐',
      regionCode: 'GL',
      name: String(code || '美元'),
      decimals: 2,
      popular: false,
      zh: [],
      zhUnitPostfix: []
    };
  }

  function symbolOf(code) {
    return findCurrency(code).symbol;
  }

  function flagOf(code) {
    return findCurrency(code).flag;
  }

  function regionCodeOf(code) {
    return findCurrency(code).regionCode;
  }

  function nameOf(code) {
    return findCurrency(code).name;
  }

  function decimalsOf(code) {
    return findCurrency(code).decimals;
  }

  function symLenTier(symbol) {
    const len = String(symbol || '').length;
    if (len <= 1) return '1';
    if (len === 2) return '2';
    if (len === 3) return '3';
    return '4';
  }

  // 检测 Windows 等不支持彩色国旗 Emoji 的平台，在非 <select> 处渲染双字母圆角微徽标兜底
  let _cachedWindowsFlagFallback = null;
  function shouldUseRegionBadge() {
    if (_cachedWindowsFlagFallback !== null) return _cachedWindowsFlagFallback;
    try {
      const ua = (typeof navigator !== 'undefined' && (navigator.userAgent || '')) || '';
      const plat = (typeof navigator !== 'undefined' && (navigator.platform || '')) || '';
      _cachedWindowsFlagFallback = /Windows|Win32|Win64/i.test(ua + ' ' + plat);
    } catch (e) {
      _cachedWindowsFlagFallback = false;
    }
    return _cachedWindowsFlagFallback;
  }

  function createFlagEl(doc, code) {
    const cur = findCurrency(code);
    const el = doc.createElement('span');
    el.setAttribute('aria-hidden', 'true');
    if (shouldUseRegionBadge()) {
      el.className = 'fx-flag fx-flag-region';
      el.textContent = cur.regionCode;
    } else {
      el.className = 'fx-flag';
      el.textContent = cur.flag;
    }
    return el;
  }

  /**
   * 返回当前模式下的互斥双分组货币列表（总计 35 项，无重复）
   * - mode === "target": 推荐目标 (9) + 更多货币 (26, ISO A-Z)
   * - mode === "source" (默认): 常用货币 (11) + 更多货币 (24, ISO A-Z)
   */
  function getGroupedCurrencies(mode) {
    const isTarget = mode === 'target';
    const primaryCodes = isTarget ? PRIORITY_TARGET_CODES : POPULAR_CODES;
    const primarySet = new Set(primaryCodes);

    const primaryItems = [];
    for (let i = 0; i < primaryCodes.length; i++) {
      const c = CURRENCY_DICT[primaryCodes[i]];
      if (c) primaryItems.push(c);
    }

    const moreItems = [];
    for (let i = 0; i < ALL_CURRENCIES.length; i++) {
      const c = ALL_CURRENCIES[i];
      if (!primarySet.has(c.code)) moreItems.push(c);
    }
    moreItems.sort((a, b) => (a.code < b.code ? -1 : (a.code > b.code ? 1 : 0)));

    return [
      {
        key: isTarget ? 'recommended' : 'popular',
        label: isTarget
          ? `推荐目标 (${primaryItems.length})`
          : `常用货币 (${primaryItems.length})`,
        items: primaryItems
      },
      {
        key: 'more',
        label: `更多货币 (${moreItems.length})`,
        items: moreItems
      }
    ];
  }

  /**
   * 6 档确定性相关性权重过滤（同档按当前 mode 默认展开序决胜）
   * rank 0: code === q
   * rank 1: symbol === q
   * rank 2: name === q || zhList.includes(q)
   * rank 3: code.startsWith(q) || symbol.startsWith(q)
   * rank 4: name.startsWith(q) || zhList.some(z => z.startsWith(q))
   * rank 5: 任一字段 includes(q)
   */
  function filterCurrencies(rawQuery, mode) {
    const groups = getGroupedCurrencies(mode);
    const ordered = [];
    for (let g = 0; g < groups.length; g++) {
      const items = groups[g].items;
      for (let i = 0; i < items.length; i++) {
        ordered.push(items[i]);
      }
    }

    const q = String(rawQuery == null ? '' : rawQuery).trim().toLowerCase();
    if (!q) return ordered;

    const scored = [];
    for (let i = 0; i < ordered.length; i++) {
      const c = ordered[i];
      const code = c.code.toLowerCase();
      const sym = c.symbol.toLowerCase();
      const name = c.name.toLowerCase();
      const zhList = Array.isArray(c.zh)
        ? c.zh.map((z) => String(z).toLowerCase())
        : [];

      let rank = -1;
      if (code === q) {
        rank = 0;
      } else if (sym === q) {
        rank = 1;
      } else if (name === q || zhList.includes(q)) {
        rank = 2;
      } else if (code.startsWith(q) || sym.startsWith(q)) {
        rank = 3;
      } else if (name.startsWith(q) || zhList.some((z) => z.startsWith(q))) {
        rank = 4;
      } else if (
        code.includes(q) ||
        sym.includes(q) ||
        name.includes(q) ||
        zhList.some((z) => z.includes(q))
      ) {
        rank = 5;
      }

      if (rank >= 0) {
        scored.push({ item: c, rank, order: i });
      }
    }

    scored.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.order - b.order));
    return scored.map((entry) => entry.item);
  }

  function formatCurrencyOption(code) {
    const c = findCurrency(code);
    return `${c.symbol} ${c.flag} ${c.code} ${c.name}`;
  }

  function getExchangeRate(rates, fromCode, toCode) {
    const r = rates || FALLBACK.rates;
    const rFrom = Number(r[fromCode]) || Number(FALLBACK.rates[fromCode]) || 1.0;
    const rTo = Number(r[toCode]) || Number(FALLBACK.rates[toCode]) || 1.0;
    if (fromCode === toCode) return 1.0;
    return rTo / rFrom;
  }

  function convertAmount(rates, value, fromCode, toCode) {
    return value * getExchangeRate(rates, fromCode, toCode);
  }

  /**
   * 格式化金额（严防科学计数法 e+，启用千分位）
   */
  function fmtAmount(n, digits) {
    const d = typeof digits === 'number' ? digits : 2;
    if (!Number.isFinite(n)) return '—';
    const fixed = n.toFixed(d);
    const parts = fixed.split('.');
    const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.length > 1 ? `${intPart}.${parts[1]}` : intPart;
  }

  function fmtRate(rate) {
    if (!Number.isFinite(rate)) return '—';
    const digits = rate < 0.01 ? 5 : (rate < 0.1 ? 4 : 2);
    return fmtAmount(rate, digits);
  }

  const api = {
    ALL_CURRENCIES,
    CURRENCY_DICT,
    POPULAR_CODES,
    PRIORITY_TARGET_CODES,
    DEFAULT_COMMON_AMOUNTS,
    FALLBACK,
    isValidCurrency,
    findCurrency,
    symbolOf,
    flagOf,
    regionCodeOf,
    nameOf,
    decimalsOf,
    symLenTier,
    shouldUseRegionBadge,
    createFlagEl,
    getGroupedCurrencies,
    filterCurrencies,
    formatCurrencyOption,
    getExchangeRate,
    convertAmount,
    fmtAmount,
    fmtRate
  };

  root.FXCurrencies = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
