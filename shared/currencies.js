(function (root) {
  'use strict';

  // 5 组确定性数字格式预设（冻结字典驱动，不依赖跨环境 Intl 默认输出）
  const FMT_EN = Object.freeze({ grouping: '3-3', group: ',', decimal: '.' });
  const FMT_EU_DOT = Object.freeze({ grouping: '3-3', group: '.', decimal: ',' });
  const FMT_EU_SPACE = Object.freeze({ grouping: '3-3', group: '\u00A0', decimal: ',' });
  const FMT_CH = Object.freeze({ grouping: '3-3', group: "'", decimal: '.' });
  const FMT_IN = Object.freeze({ grouping: '2-2-3', group: ',', decimal: '.' });

  /**
   * 35 种全球主流及高频外币统一元数据字典
   * - symbol: 强制消歧符号（CNY -> CN¥, JPY -> JP¥, HKD -> HK$, TWD -> NT$, SGD -> S$, CAD -> CA$, AUD -> AU$, NZD -> NZ$, MXN -> MX$, CLP -> CLP$）
   * - flag: Unicode 旗帜 Emoji；regionCode: Windows 无彩色旗帜兜底双字母区码
   * - decimals: 常规展示小数位（JPY/KRW/CLP/VND 为 0，其余为 2）
   * - numFmt: 确定性数字分隔符与小数点规范（FMT_EN / FMT_EU_DOT / FMT_EU_SPACE / FMT_CH / FMT_IN）
   * - zh: 中文识别关键词；zhUnitPostfix: 仅允许后置的中文单字单位（严禁前置防误报）
   */
  const ALL_CURRENCIES = [
    { code: 'USD', symbol: '$', symSize: '12px', flag: '🇺🇸', regionCode: 'US', name: '美元', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['美元', '美金', '美刀', '美圆'], zhUnitPostfix: ['刀'] },
    { code: 'EUR', symbol: '€', symSize: '12px', flag: '🇪🇺', regionCode: 'EU', name: '欧元', decimals: 2, numFmt: FMT_EU_DOT, popular: true, zh: ['欧元', '欧圆'], zhUnitPostfix: ['欧'] },
    { code: 'JPY', symbol: 'JP¥', symSize: '10px', flag: '🇯🇵', regionCode: 'JP', name: '日元', decimals: 0, numFmt: FMT_EN, popular: true, zh: ['日元', '日币', '日圆'], zhUnitPostfix: ['円'] },
    { code: 'GBP', symbol: '£', symSize: '12px', flag: '🇬🇧', regionCode: 'GB', name: '英镑', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['英镑'], zhUnitPostfix: ['镑'] },
    { code: 'CNY', symbol: 'CN¥', symSize: '10px', flag: '🇨🇳', regionCode: 'CN', name: '人民币', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['人民币', '人名币', 'RMB'], zhUnitPostfix: [] },
    { code: 'HKD', symbol: 'HK$', symSize: '10px', flag: '🇭🇰', regionCode: 'HK', name: '港币', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['港币', '港元'], zhUnitPostfix: [] },
    { code: 'TWD', symbol: 'NT$', symSize: '10px', flag: '🇹🇼', regionCode: 'TW', name: '新台币', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['新台币', '台币'], zhUnitPostfix: [] },
    { code: 'KRW', symbol: '₩', symSize: '12px', flag: '🇰🇷', regionCode: 'KR', name: '韩元', decimals: 0, numFmt: FMT_EN, popular: false, zh: ['韩元', '韩币'], zhUnitPostfix: [] },
    { code: 'TRY', symbol: '₺', symSize: '12px', flag: '🇹🇷', regionCode: 'TR', name: '土耳其里拉', decimals: 2, numFmt: FMT_EU_DOT, popular: true, zh: ['土耳其里拉', '里拉'], zhUnitPostfix: [] },
    { code: 'EGP', symbol: 'E£', symSize: '11px', flag: '🇪🇬', regionCode: 'EG', name: '埃及镑', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['埃及镑'], zhUnitPostfix: [] },
    { code: 'CLP', symbol: 'CLP$', symSize: '9.5px', flag: '🇨🇱', regionCode: 'CL', name: '智利比索', decimals: 0, numFmt: FMT_EU_DOT, popular: true, zh: ['智利比索'], zhUnitPostfix: [] },
    { code: 'PHP', symbol: '₱', symSize: '12px', flag: '🇵🇭', regionCode: 'PH', name: '菲律宾比索', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['菲律宾比索'], zhUnitPostfix: [] },
    { code: 'THB', symbol: '฿', symSize: '12px', flag: '🇹🇭', regionCode: 'TH', name: '泰铢', decimals: 2, numFmt: FMT_EN, popular: true, zh: ['泰铢'], zhUnitPostfix: [] },
    { code: 'SGD', symbol: 'S$', symSize: '11px', flag: '🇸🇬', regionCode: 'SG', name: '新加坡元', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['新加坡元', '新币'], zhUnitPostfix: [] },
    { code: 'CAD', symbol: 'CA$', symSize: '10px', flag: '🇨🇦', regionCode: 'CA', name: '加元', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['加元', '加拿大元'], zhUnitPostfix: [] },
    { code: 'AUD', symbol: 'AU$', symSize: '10px', flag: '🇦🇺', regionCode: 'AU', name: '澳元', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['澳元', '澳大利亚元'], zhUnitPostfix: [] },
    { code: 'RUB', symbol: '₽', symSize: '12px', flag: '🇷🇺', regionCode: 'RU', name: '俄罗斯卢布', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['俄罗斯卢布', '卢布'], zhUnitPostfix: [] },
    { code: 'INR', symbol: '₹', symSize: '12px', flag: '🇮🇳', regionCode: 'IN', name: '印度卢比', decimals: 2, numFmt: FMT_IN, popular: false, zh: ['印度卢比', '卢比'], zhUnitPostfix: [] },
    { code: 'BRL', symbol: 'R$', symSize: '11px', flag: '🇧🇷', regionCode: 'BR', name: '巴西雷亚尔', decimals: 2, numFmt: FMT_EU_DOT, popular: false, zh: ['巴西雷亚尔', '雷亚尔'], zhUnitPostfix: [] },
    { code: 'MXN', symbol: 'MX$', symSize: '10px', flag: '🇲🇽', regionCode: 'MX', name: '墨西哥比索', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['墨西哥比索'], zhUnitPostfix: [] },
    { code: 'VND', symbol: '₫', symSize: '12px', flag: '🇻🇳', regionCode: 'VN', name: '越南盾', decimals: 0, numFmt: FMT_EU_DOT, popular: false, zh: ['越南盾'], zhUnitPostfix: [] },
    { code: 'AED', symbol: 'AED', symSize: '10px', flag: '🇦🇪', regionCode: 'AE', name: '阿联酋迪拉姆', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['阿联酋迪拉姆', '迪拉姆'], zhUnitPostfix: [] },
    { code: 'SAR', symbol: 'SAR', symSize: '10px', flag: '🇸🇦', regionCode: 'SA', name: '沙特里亚尔', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['沙特里亚尔'], zhUnitPostfix: [] },
    { code: 'CHF', symbol: 'CHF', symSize: '10px', flag: '🇨🇭', regionCode: 'CH', name: '瑞士法郎', decimals: 2, numFmt: FMT_CH, popular: false, zh: ['瑞士法郎', '法郎'], zhUnitPostfix: [] },
    { code: 'SEK', symbol: 'kr', symSize: '11px', flag: '🇸🇪', regionCode: 'SE', name: '瑞典克朗', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['瑞典克朗'], zhUnitPostfix: [] },
    { code: 'NOK', symbol: 'kr', symSize: '11px', flag: '🇳🇴', regionCode: 'NO', name: '挪威克朗', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['挪威克朗'], zhUnitPostfix: [] },
    { code: 'DKK', symbol: 'kr', symSize: '11px', flag: '🇩🇰', regionCode: 'DK', name: '丹麦克朗', decimals: 2, numFmt: FMT_EU_DOT, popular: false, zh: ['丹麦克朗'], zhUnitPostfix: [] },
    { code: 'NZD', symbol: 'NZ$', symSize: '10px', flag: '🇳🇿', regionCode: 'NZ', name: '新西兰元', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['新西兰元', '纽币'], zhUnitPostfix: [] },
    { code: 'IDR', symbol: 'Rp', symSize: '11px', flag: '🇮🇩', regionCode: 'ID', name: '印尼卢比', decimals: 2, numFmt: FMT_EU_DOT, popular: false, zh: ['印尼卢比'], zhUnitPostfix: [] },
    { code: 'MYR', symbol: 'RM', symSize: '11px', flag: '🇲🇾', regionCode: 'MY', name: '马来西亚林吉特', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['马来西亚林吉特', '林吉特', '令吉', '马币'], zhUnitPostfix: [] },
    { code: 'ZAR', symbol: 'R', symSize: '12px', flag: '🇿🇦', regionCode: 'ZA', name: '南非兰特', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['南非兰特', '兰特'], zhUnitPostfix: [] },
    { code: 'PLN', symbol: 'zł', symSize: '11px', flag: '🇵🇱', regionCode: 'PL', name: '波兰兹罗提', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['波兰兹罗提'], zhUnitPostfix: [] },
    { code: 'CZK', symbol: 'Kč', symSize: '11px', flag: '🇨🇿', regionCode: 'CZ', name: '捷克克朗', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['捷克克朗'], zhUnitPostfix: [] },
    { code: 'ILS', symbol: '₪', symSize: '12px', flag: '🇮🇱', regionCode: 'IL', name: '以色列新谢克尔', decimals: 2, numFmt: FMT_EN, popular: false, zh: ['以色列新谢克尔'], zhUnitPostfix: [] },
    { code: 'HUF', symbol: 'Ft', symSize: '11px', flag: '🇭🇺', regionCode: 'HU', name: '匈牙利福林', decimals: 2, numFmt: FMT_EU_SPACE, popular: false, zh: ['匈牙利福林'], zhUnitPostfix: [] }
  ];

  // v1.5.0 单一 35 币种默认优先序（首行 USD/EUR/JPY/CNY/GBP，前 11 项默认 2 行全覆盖高频）
  const DEFAULT_POPULAR_ORDER = [
    // 第 1 行（1~5）
    'USD', 'EUR', 'JPY', 'CNY', 'GBP',
    // 第 2 行（6~11）
    'HKD', 'KRW', 'TWD', 'SGD', 'AUD', 'CAD',
    // 第 3 行（12~17）
    'THB', 'MYR', 'CHF', 'TRY', 'PHP', 'VND',
    // 第 4 行（18~23）
    'NZD', 'IDR', 'INR', 'BRL', 'MXN', 'AED',
    // 第 5 行（24~29）
    'SAR', 'RUB', 'SEK', 'NOK', 'DKK', 'PLN',
    // 第 6 行（30~35）
    'CZK', 'HUF', 'ZAR', 'ILS', 'EGP', 'CLP'
  ];

  // 兼容导出：指向默认前 11 项（供 content.js 等无参调用保持兼容）
  const POPULAR_CODES = DEFAULT_POPULAR_ORDER.slice(0, 11);

  // 7 种非 Frankfurter/ECB 覆盖币种（Hover 历史走势严格 0 外网请求直走本地快照）
  const FRANKFURTER_UNSUPPORTED = new Set(['TWD', 'VND', 'EGP', 'CLP', 'RUB', 'AED', 'SAR']);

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

  function isFrankfurterSupported(fromCode, toCode) {
    if (!isValidCurrency(fromCode) || !isValidCurrency(toCode)) return false;
    return !FRANKFURTER_UNSUPPORTED.has(fromCode) && !FRANKFURTER_UNSUPPORTED.has(toCode);
  }

  /**
   * 自愈清洗 35 币种有序全排列：剔除非法值、去重、按 DEFAULT_POPULAR_ORDER 补尾
   */
  function sanitizePopularOrder(raw) {
    const seen = new Set();
    const out = [];
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        const code = raw[i];
        if (isValidCurrency(code) && !seen.has(code)) {
          seen.add(code);
          out.push(code);
        }
      }
    }
    for (let i = 0; i < DEFAULT_POPULAR_ORDER.length; i++) {
      const code = DEFAULT_POPULAR_ORDER[i];
      if (!seen.has(code)) {
        seen.add(code);
        out.push(code);
      }
    }
    return out;
  }

  function isPopularOrderDefault(order) {
    if (!Array.isArray(order) || order.length !== DEFAULT_POPULAR_ORDER.length) return false;
    for (let i = 0; i < DEFAULT_POPULAR_ORDER.length; i++) {
      if (order[i] !== DEFAULT_POPULAR_ORDER[i]) return false;
    }
    return true;
  }

  function clampQuickRows(rows) {
    const n = Number(rows);
    if (!Number.isInteger(n) || n < 1 || n > 6) return 2;
    return n;
  }

  /**
   * 根据 1~6 行配置计算快捷网格展示币种数：min(35, 6R - 1) -> 5/11/17/23/29/35
   */
  function getVisibleQuickCount(rows) {
    const r = clampQuickRows(rows);
    return Math.min(ALL_CURRENCIES.length, 6 * r - 1);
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
      numFmt: FMT_EN,
      popular: false,
      zh: [],
      zhUnitPostfix: []
    };
  }

  function numberFormatOf(code) {
    if (isValidCurrency(code) && CURRENCY_DICT[code].numFmt) {
      return CURRENCY_DICT[code].numFmt;
    }
    return FMT_EN;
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

  // 单旗帜 Emoji 字形渲染探测：识别国行 macOS / 部分 Linux 缺失的彩色旗帜（如 TWD 豆腐块 ☒ 或拆成双字母）
  const _flagSupportCache = Object.create(null);
  let _flagProbeCanvas = null;
  let _flagProbeCtx = null;
  let _flagProbeUsWidth = 0;

  function ensureFlagProbeCtx() {
    if (_flagProbeCtx !== null) return _flagProbeCtx;
    try {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        _flagProbeCtx = false;
        return false;
      }
      const canvas = document.createElement('canvas');
      canvas.width = 20;
      canvas.height = 16;
      const ctx = canvas.getContext && canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx || typeof ctx.getImageData !== 'function') {
        _flagProbeCtx = false;
        return false;
      }
      _flagProbeCanvas = canvas;
      _flagProbeCtx = ctx;
      ctx.font = '14px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textBaseline = 'top';
      _flagProbeUsWidth = Number(ctx.measureText('🇺🇸').width) || 0;
      return ctx;
    } catch (e) {
      _flagProbeCtx = false;
      return false;
    }
  }

  function isFlagEmojiSupported(flagEmoji) {
    if (shouldUseRegionBadge()) return false;
    if (!flagEmoji || typeof flagEmoji !== 'string') return false;
    if (Object.prototype.hasOwnProperty.call(_flagSupportCache, flagEmoji)) {
      return _flagSupportCache[flagEmoji];
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return true;
    }
    const ctx = ensureFlagProbeCtx();
    if (!ctx) return true;
    try {
      ctx.clearRect(0, 0, _flagProbeCanvas.width, _flagProbeCanvas.height);
      ctx.font = '14px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textBaseline = 'top';
      if (_flagProbeUsWidth > 0) {
        const w = Number(ctx.measureText(flagEmoji).width) || 0;
        if (w > _flagProbeUsWidth * 1.38) {
          _flagSupportCache[flagEmoji] = false;
          return false;
        }
      }
      ctx.fillText(flagEmoji, 1, 1);
      const data = ctx.getImageData(0, 0, 20, 16).data;
      let visiblePixels = 0;
      let chromaticPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a <= 32) continue;
        visiblePixels++;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
        if (max - min > 18) {
          chromaticPixels++;
          if (chromaticPixels >= 2) break;
        }
      }
      const supported = visiblePixels > 0 && chromaticPixels >= 2;
      _flagSupportCache[flagEmoji] = supported;
      return supported;
    } catch (e) {
      _flagSupportCache[flagEmoji] = false;
      return false;
    }
  }

  function createFlagEl(doc, code) {
    const cur = findCurrency(code);
    const el = doc.createElement('span');
    el.setAttribute('aria-hidden', 'true');
    if (shouldUseRegionBadge() || !isFlagEmojiSupported(cur.flag)) {
      el.className = 'fx-flag fx-flag-region';
      el.textContent = cur.regionCode;
    } else {
      el.className = 'fx-flag';
      el.textContent = cur.flag;
    }
    return el;
  }

  /**
   * 返回当前模式下的分组货币列表（总计 35 项，无重复）
   * - 无 opts（如 content.js:854 无参调用）：保持 v1.4.2 100% 向后兼容
   *   - mode === "target": 推荐目标 (9) + 更多货币 (26, ISO A-Z)
   *   - mode === "source": 常用货币 (11) + 更多货币 (24, ISO A-Z)
   * - 传入 opts = { popularOrder, quickRows }（Popup v1.5.0 调用）：
   *   - mode === "source":
   *     - quickRows === 6: 单组 全部货币 (35)（按 popularOrder）
   *     - 1 <= quickRows <= 5: 当前网格展示 (N) + 其余货币 (35-N)
   *   - mode === "target":
   *     - 推荐目标 (9) + 其余货币 (26)（按 popularOrder 顺序）
   */
  function getGroupedCurrencies(mode, opts) {
    const isTarget = mode === 'target' || mode === 'third';

    if (opts && typeof opts === 'object') {
      const order = sanitizePopularOrder(opts.popularOrder);
      if (isTarget) {
        const recSet = new Set(PRIORITY_TARGET_CODES);
        const primaryItems = [];
        for (let i = 0; i < PRIORITY_TARGET_CODES.length; i++) {
          const c = CURRENCY_DICT[PRIORITY_TARGET_CODES[i]];
          if (c) primaryItems.push(c);
        }
        const restItems = [];
        for (let i = 0; i < order.length; i++) {
          if (!recSet.has(order[i])) {
            restItems.push(CURRENCY_DICT[order[i]]);
          }
        }
        return [
          {
            key: 'recommended',
            label: `推荐目标 (${primaryItems.length})`,
            items: primaryItems
          },
          {
            key: 'rest',
            label: `其余货币 (${restItems.length})`,
            items: restItems
          }
        ];
      }

      const r = clampQuickRows(opts.quickRows);
      if (r === 6) {
        const allItems = order.map((code) => CURRENCY_DICT[code]);
        return [
          {
            key: 'all',
            label: `全部货币 (${allItems.length})`,
            items: allItems
          }
        ];
      }

      const visibleCount = getVisibleQuickCount(r);
      const gridItems = order.slice(0, visibleCount).map((code) => CURRENCY_DICT[code]);
      const restItems = order.slice(visibleCount).map((code) => CURRENCY_DICT[code]);
      return [
        {
          key: 'grid',
          label: `当前网格展示 (${gridItems.length})`,
          items: gridItems
        },
        {
          key: 'rest',
          label: `其余货币 (${restItems.length})`,
          items: restItems
        }
      ];
    }

    // 无 opts 向后兼容分支（保障 content.js:854 零改动稳定运行）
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
   * 6 档确定性相关性权重过滤（同档按当前 mode & opts 默认展开序决胜）
   * rank 0: code === q
   * rank 1: symbol === q
   * rank 2: name === q || zhList.includes(q)
   * rank 3: code.startsWith(q) || symbol.startsWith(q)
   * rank 4: name.startsWith(q) || zhList.some(z => z.startsWith(q))
   * rank 5: 任一字段 includes(q)
   */
  function filterCurrencies(rawQuery, mode, opts) {
    const groups = getGroupedCurrencies(mode, opts);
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
    if (shouldUseRegionBadge() || !isFlagEmojiSupported(c.flag)) {
      return `${c.symbol} ${c.code} ${c.name}`;
    }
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
   * 格式化金额（严防科学计数法 e+，强制千分位分组，支持 5 组确定性地区分隔符）
   * 兼容签名：
   * - fmtAmount(n) / fmtAmount(n, digits) -> 默认 FMT_EN + digits ?? 2
   * - fmtAmount(n, code) -> 按 code 的 numFmt 与 decimals
   * - fmtAmount(n, { code, digits, group, decimal, grouping, adaptiveMicro }) -> 允许按需覆盖
   */
  function fmtAmount(n, digitsOrOpts) {
    if (!Number.isFinite(n)) return '—';

    let code = null;
    let baseFmt = FMT_EN;
    let d = 2;
    let groupSep = baseFmt.group;
    let decimalSep = baseFmt.decimal;
    let grouping = baseFmt.grouping;
    let adaptiveMicro = false;

    if (typeof digitsOrOpts === 'number') {
      d = digitsOrOpts;
    } else if (typeof digitsOrOpts === 'string') {
      code = digitsOrOpts;
      baseFmt = numberFormatOf(code);
      groupSep = baseFmt.group;
      decimalSep = baseFmt.decimal;
      grouping = baseFmt.grouping;
      d = decimalsOf(code);
    } else if (digitsOrOpts && typeof digitsOrOpts === 'object') {
      code = typeof digitsOrOpts.code === 'string' ? digitsOrOpts.code : null;
      baseFmt = code ? numberFormatOf(code) : FMT_EN;
      groupSep = typeof digitsOrOpts.group === 'string' ? digitsOrOpts.group : baseFmt.group;
      decimalSep = typeof digitsOrOpts.decimal === 'string' ? digitsOrOpts.decimal : baseFmt.decimal;
      grouping = typeof digitsOrOpts.grouping === 'string' ? digitsOrOpts.grouping : baseFmt.grouping;
      d = typeof digitsOrOpts.digits === 'number'
        ? digitsOrOpts.digits
        : (code ? decimalsOf(code) : 2);
      adaptiveMicro = digitsOrOpts.adaptiveMicro === true;
    }

    const safeDigits = Number.isInteger(d) && d >= 0 ? Math.min(20, d) : 2;
    const absVal = Math.abs(n);
    let absFixed = absVal.toFixed(safeDigits);

    if (adaptiveMicro && n !== 0 && Number(absFixed) === 0) {
      const microDigits = Math.min(6, Math.max(safeDigits, Math.ceil(-Math.log10(absVal)) + 1));
      absFixed = absVal.toFixed(microDigits);
      if (absFixed.includes('.')) {
        const splitMicro = absFixed.split('.');
        let frac = splitMicro[1];
        while (frac.length > safeDigits && frac.endsWith('0')) {
          frac = frac.slice(0, -1);
        }
        absFixed = frac.length > 0 ? `${splitMicro[0]}.${frac}` : splitMicro[0];
      }
    }

    const isNeg = n < 0 && Number(absFixed) !== 0;

    const parts = absFixed.split('.');
    const intRaw = parts[0];
    let groupedInt;
    if (grouping === '2-2-3' && intRaw.length > 3) {
      const head = intRaw.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, () => groupSep);
      const tail = intRaw.slice(-3);
      groupedInt = `${head}${groupSep}${tail}`;
    } else {
      groupedInt = intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, () => groupSep);
    }

    const body = parts.length > 1 ? `${groupedInt}${decimalSep}${parts[1]}` : groupedInt;
    return isNeg ? `-${body}` : body;
  }

  /**
   * 格式化汇率（保持 <0.01->5 / <0.1->4 / >=0.1->2 精度不被 0 位币种截断，分隔符跟随目标币种）
   */
  function fmtRate(rate, codeOrOpts) {
    if (!Number.isFinite(rate)) return '—';
    const defaultDigits = rate < 0.01 ? 5 : (rate < 0.1 ? 4 : 2);
    if (codeOrOpts === undefined || codeOrOpts === null) {
      return fmtAmount(rate, defaultDigits);
    }
    if (typeof codeOrOpts === 'string') {
      return fmtAmount(rate, { code: codeOrOpts, digits: defaultDigits });
    }
    if (typeof codeOrOpts === 'object') {
      const digits = typeof codeOrOpts.digits === 'number' ? codeOrOpts.digits : defaultDigits;
      return fmtAmount(rate, Object.assign({}, codeOrOpts, { digits }));
    }
    return fmtAmount(rate, defaultDigits);
  }

  const api = {
    FMT_EN,
    FMT_EU_DOT,
    FMT_EU_SPACE,
    FMT_CH,
    FMT_IN,
    ALL_CURRENCIES,
    CURRENCY_DICT,
    DEFAULT_POPULAR_ORDER,
    POPULAR_CODES,
    FRANKFURTER_UNSUPPORTED,
    PRIORITY_TARGET_CODES,
    DEFAULT_COMMON_AMOUNTS,
    FALLBACK,
    isValidCurrency,
    isFrankfurterSupported,
    sanitizePopularOrder,
    isPopularOrderDefault,
    clampQuickRows,
    getVisibleQuickCount,
    findCurrency,
    symbolOf,
    flagOf,
    regionCodeOf,
    nameOf,
    decimalsOf,
    numberFormatOf,
    symLenTier,
    shouldUseRegionBadge,
    isFlagEmojiSupported,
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
