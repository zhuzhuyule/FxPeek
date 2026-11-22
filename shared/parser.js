(function (root) {
  'use strict';

  const FXCurrencies = root.FXCurrencies || (typeof require === 'function' ? require('./currencies.js') : null);

  // 全角符号归一（1:1 保持 UTF-16 长度与索引一致）
  function normalizeFullWidth(str) {
    return String(str == null ? '' : str)
      .replace(/\uFFE5/g, '¥')  // ￥ -> ¥
      .replace(/\uFF04/g, '$'); // ＄ -> $
  }

  // 欧洲/点千分位习惯币种集合
  const EURO_DOT_THOUSAND_CODES = new Set([
    'EUR', 'PLN', 'CZK', 'HUF', 'DKK', 'SEK', 'NOK',
    'IDR', 'VND', 'CLP', 'BRL', 'TRY'
  ]);

  /**
   * 本地化数字解析（DIAG-10）
   * 兼容：
   * - 英美：1,299.50 / 1,299 / 19.99
   * - 欧式：1.299,50 / 19,99 / 1.299.000,50 / 1.299（欧式币种）
   * - 空格/窄不换行空格千分位：1 299 / 1\u00A0299,50 / 1\u202F299.50
   */
  function parseLocalizedNumber(numStr, currencyHint) {
    if (typeof numStr !== 'string') return null;
    const cleaned = numStr.trim().replace(/[\u00A0\u202F ]/g, '');
    if (!cleaned || !/^\d[\d.,]*$/.test(cleaned)) return null;

    const hasDot = cleaned.includes('.');
    const hasComma = cleaned.includes(',');

    let canonical = cleaned;
    if (hasDot && hasComma) {
      const lastDot = cleaned.lastIndexOf('.');
      const lastComma = cleaned.lastIndexOf(',');
      if (lastComma > lastDot) {
        // 欧式：1.299,50 -> 1299.50
        canonical = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        // 英美：1,299.50 -> 1299.50
        canonical = cleaned.replace(/,/g, '');
      }
    } else if (hasComma) {
      if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
        // 英美千分位：1,299 / 1,299,000
        canonical = cleaned.replace(/,/g, '');
      } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
        // 欧式小数：19,99 / 1299,5
        canonical = cleaned.replace(',', '.');
      } else {
        return null;
      }
    } else if (hasDot) {
      if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(cleaned)) {
        // 多段欧式千分位：1.299.000
        canonical = cleaned.replace(/\./g, '');
      } else if (/^[1-9]\d{0,2}\.\d{3}$/.test(cleaned) && currencyHint && EURO_DOT_THOUSAND_CODES.has(currencyHint)) {
        // 单段欧式千分位：1.299 € / Rp 50.000
        canonical = cleaned.replace(/\./g, '');
      } else if (/^\d+\.\d{1,4}$/.test(cleaned)) {
        canonical = cleaned;
      } else {
        return null;
      }
    }

    const val = Number(canonical);
    return Number.isFinite(val) ? val : null;
  }

  // 扩展日站域名特征（DIAG-11）
  const JA_HOST_PATTERNS = [
    /(?:^|\.)jp$/i,
    /amazon\.co\.jp/i,
    /rakuten\.co\.jp/i,
    /yahoo\.co\.jp/i,
    /(?:^|\.)dmm\.com$/i,
    /(?:^|\.)mercari\.com$/i,
    /(?:^|\.)dlsite\.com$/i,
    /(?:^|\.)booth\.pm$/i,
    /(?:^|\.)amiami\.com$/i,
    /(?:^|\.)suruga-ya\.com$/i,
    /(?:^|\.)animate-onlineshop\.jp$/i,
    /(?:^|\.)melonbooks\.co\.jp$/i,
    /(?:^|\.)toranoana\.jp$/i,
    /(?:^|\.)zozo\.jp$/i,
    /(?:^|\.)biccamera\.com$/i,
    /(?:^|\.)yodobashi\.com$/i
  ];

  const CN_HOST_PATTERNS = [
    /(?:^|\.)cn$/i,
    /(?:^|\.)taobao\.com$/i,
    /(?:^|\.)tmall\.com$/i,
    /(?:^|\.)jd\.com$/i,
    /(?:^|\.)pinduoduo\.com$/i,
    /(?:^|\.)xiaohongshu\.com$/i,
    /(?:^|\.)weibo\.com$/i,
    /(?:^|\.)bilibili\.com$/i,
    /(?:^|\.)1688\.com$/i
  ];

  function isJapaneseHost(host) {
    const h = String(host || '').toLowerCase();
    return JA_HOST_PATTERNS.some((re) => re.test(h));
  }

  function isChineseHost(host) {
    const h = String(host || '').toLowerCase();
    return CN_HOST_PATTERNS.some((re) => re.test(h));
  }

  /**
   * 提取页面结构化价格币种元数据（DIAG-11）
   * 优先级：meta product:price:currency / og:price:currency / [itemprop=priceCurrency] / JSON-LD priceCurrency
   */
  function extractPageCurrencyHint(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    try {
      const metaSelectors = [
        'meta[property="product:price:currency"]',
        'meta[property="og:price:currency"]',
        'meta[name="twitter:data2"]',
        'meta[itemprop="priceCurrency"]',
        '[itemprop="priceCurrency"]'
      ];
      for (let i = 0; i < metaSelectors.length; i++) {
        const el = doc.querySelector(metaSelectors[i]);
        if (!el) continue;
        const raw = (el.getAttribute && el.getAttribute('content')) || el.textContent || '';
        const code = raw.trim().toUpperCase();
        if (FXCurrencies && FXCurrencies.isValidCurrency(code)) {
          return code;
        }
      }

      if (typeof doc.querySelectorAll === 'function') {
        const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
        for (let i = 0; i < scripts.length && i < 12; i++) {
          const txt = scripts[i].textContent || '';
          if (!txt.includes('priceCurrency')) continue;
          const m = txt.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/);
          if (m && FXCurrencies && FXCurrencies.isValidCurrency(m[1])) {
            return m[1];
          }
        }
      }
    } catch (e) {
      // 忽略异常
    }
    return null;
  }

  function samplePageHasJapaneseKana(doc) {
    if (!doc || !doc.body) return false;
    try {
      const text = (doc.body.innerText || doc.body.textContent || '').slice(0, 4000);
      const matches = text.match(/[\u3040-\u309F\u30A0-\u30FF]/g);
      return Boolean(matches && matches.length >= 6);
    } catch (e) {
      return false;
    }
  }

  /**
   * 智能判定裸 ¥ 为 JPY 或 CNY（DIAG-11）
   */
  function detectYenOrYuan(text, contextStr, numVal, env) {
    const normText = normalizeFullWidth(text || '');
    const e = env || {};

    // 1. 显式标记
    if (/JP\s*¥|円|日元|日币|JPY/.test(normText)) return 'JPY';
    if (/CN\s*¥|人民币|CNY|RMB/.test(normText)) return 'CNY';

    // 2. 页面权威结构化元数据
    if (e.pageCurrency === 'JPY' || e.pageCurrency === 'CNY') {
      return e.pageCurrency;
    }

    const combined = normalizeFullWidth((contextStr || '') + ' ' + normText);
    const hasJapaneseKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(combined);
    // 注意：発売元 / 販売元 含「元」，须归入日文词，且移除了裸单字「元」
    const hasJpWords = /(税込|税抜|送料|価格|本体|ポイント|カート|円|発売元|販売元|出荷元)/.test(combined);
    const isJaHost = Boolean(e.isJaHost || isJapaneseHost(e.host));
    const isCnHost = Boolean(e.isCnHost || isChineseHost(e.host));
    const docLang = String(e.docLang || '').toLowerCase();

    if (hasJapaneseKana || hasJpWords || isJaHost || docLang.startsWith('ja')) {
      return 'JPY';
    }

    // 若浏览器翻译把 lang 改成了 zh，但首屏采样仍有大量假名且非中国站，依然判定为 JPY
    if (e.pageHasKana && !isCnHost) {
      return 'JPY';
    }

    const hasCnWords = /(包邮|免运费|现价|售价|原价|券后|到手价|人民币|满减|月销|折后)/.test(combined);
    if (hasCnWords || isCnHost || docLang.startsWith('zh')) {
      return 'CNY';
    }

    // 3. 数值启发式：日元通常无小数且基数 >= 1000
    if (numVal >= 1000 && Number.isInteger(numVal)) {
      return 'JPY';
    }
    return 'CNY';
  }

  function detectKrCurrency(env) {
    const e = env || {};
    if (e.pageCurrency === 'SEK' || e.pageCurrency === 'NOK' || e.pageCurrency === 'DKK') {
      return e.pageCurrency;
    }
    const h = String(e.host || '').toLowerCase();
    if (h.endsWith('.no')) return 'NOK';
    if (h.endsWith('.dk')) return 'DKK';
    return 'SEK';
  }

  // ---------- 正则词表编译（DIAG-07 / DIAG-08 / DIAG-09 / DIAG-10） ----------

  // 严格数字模式（不含前后边界，拼接时外加 (?<![\d.,]) 与 (?![\d.,])）
  const NUM_CORE = '(?:' +
    '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?' +
    '|\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?' +
    '|\\d{1,3}(?:[\\u00A0\\u202F ]\\d{3})+(?:[.,]\\d{1,2})?' +
    '|\\d+(?:[.,]\\d{1,2})?' +
  ')';

  const NUM_BOUNDED = '(?<![\\d.,])(' + NUM_CORE + ')(?![\\d.,])';

  // 1) 多字符带前缀符号（2~3 字母允许可选空格如 AU $12 / HK $100 / NT $300；单字母 A$/C$/S$/R$ 严禁空格以防误吃英文冠词 "a $10"）
  const PREFIXED_SYM_ENTRIES = [
    { re: 'CLP\\s*\\$', code: 'CLP' },
    { re: 'US\\s*\\$', code: 'USD' },
    { re: 'AU\\s*\\$', code: 'AUD' },
    { re: 'CA\\s*\\$', code: 'CAD' },
    { re: 'HK\\s*\\$', code: 'HKD' },
    { re: 'NT\\s*\\$', code: 'TWD' },
    { re: 'TW\\s*\\$', code: 'TWD' },
    { re: 'SG\\s*\\$', code: 'SGD' },
    { re: 'NZ\\s*\\$', code: 'NZD' },
    { re: 'MX\\s*\\$', code: 'MXN' },
    { re: 'CN\\s*¥', code: 'CNY' },
    { re: 'JP\\s*¥', code: 'JPY' },
    { re: 'E\\s*£', code: 'EGP' },
    { re: 'A\\$', code: 'AUD' },
    { re: 'C\\$', code: 'CAD' },
    { re: 'S\\$', code: 'SGD' },
    { re: 'R\\$', code: 'BRL' }
  ];

  const PREFIXED_SYM_ALT = PREFIXED_SYM_ENTRIES.map((e) => e.re).join('|');
  const RE_PREFIXED_SYM_BEFORE = new RegExp('(?<![A-Za-z])(' + PREFIXED_SYM_ALT + ')\\s*' + NUM_BOUNDED, 'g');
  const RE_PREFIXED_SYM_AFTER = new RegExp(NUM_BOUNDED + '\\s*(?<![A-Za-z])(' + PREFIXED_SYM_ALT + ')', 'g');

  function resolvePrefixedSymCode(tok) {
    const t = tok.replace(/\s+/g, '');
    switch (t) {
      case 'CLP$': return 'CLP';
      case 'US$': return 'USD';
      case 'AU$':
      case 'A$': return 'AUD';
      case 'CA$':
      case 'C$': return 'CAD';
      case 'HK$': return 'HKD';
      case 'NT$':
      case 'TW$': return 'TWD';
      case 'SG$':
      case 'S$': return 'SGD';
      case 'NZ$': return 'NZD';
      case 'MX$': return 'MXN';
      case 'R$': return 'BRL';
      case 'CN¥': return 'CNY';
      case 'JP¥': return 'JPY';
      case 'E£': return 'EGP';
      default: return null;
    }
  }

  // 2) 单图形货币符号（裸符号前强制 (?<![A-Za-z]) 防截断未知前缀）
  const GRAPHIC_SYM_MAP = {
    '$': 'USD',
    '€': 'EUR',
    '£': 'GBP',
    '¥': 'YEN_AMBIGUOUS',
    '円': 'JPY',
    '₩': 'KRW',
    '₺': 'TRY',
    '₱': 'PHP',
    '฿': 'THB',
    '₽': 'RUB',
    '₹': 'INR',
    '₫': 'VND',
    '₪': 'ILS'
  };
  const RE_GRAPHIC_BEFORE = new RegExp('(?<![A-Za-z])([$€£¥₩₺₱฿₽₹₫₪])\\s*' + NUM_BOUNDED, 'g');
  const RE_GRAPHIC_AFTER = new RegExp(NUM_BOUNDED + '\\s*([$€£¥円₩₺₱฿₽₹₫₪])(?![A-Za-z])', 'g');

  // 3) 字母/变音符号货币（RM / Rp / zł / Kč / Ft / kr / R）—— 严格大小写与边界
  const RE_LETTER_SYM_BEFORE = new RegExp('(?<![A-Za-z])(RM|Rp\\.?|zł|Kč|Ft|kr\\.?|R)(?![A-Za-z])\\s*' + NUM_BOUNDED, 'g');
  const RE_LETTER_SYM_AFTER = new RegExp(NUM_BOUNDED + '\\s*(?<![A-Za-z])(RM|zł|Kč|Ft|kr\\.?)(?![A-Za-z])', 'g');

  // 4) 3 字母 ISO 代码 —— 严格区分大小写（禁止 'i' 标志，杜绝 Try 14 days / rub 2 / php 8.3）
  const ISO_CODES = (FXCurrencies ? FXCurrencies.ALL_CURRENCIES.map((c) => c.code) : ['USD', 'CNY', 'EUR'])
    .concat(['RMB'])
    .sort((a, b) => b.length - a.length);
  const ISO_ALT = ISO_CODES.join('|');
  const RE_ISO_BEFORE = new RegExp('(?<![A-Za-z])(' + ISO_ALT + ')(?![A-Za-z])\\s*:?\\s*' + NUM_BOUNDED, 'g');
  const RE_ISO_AFTER = new RegExp(NUM_BOUNDED + '\\s*(?<![A-Za-z])(' + ISO_ALT + ')(?![A-Za-z])', 'g');

  // 5) 多字中文货币全称（由 ALL_CURRENCIES 自动编译，允许前置与后置）
  const ZH_MULTI_MAP = Object.create(null);
  if (FXCurrencies) {
    for (let i = 0; i < FXCurrencies.ALL_CURRENCIES.length; i++) {
      const c = FXCurrencies.ALL_CURRENCIES[i];
      if (c.name && c.name.length >= 2) ZH_MULTI_MAP[c.name] = c.code;
      if (Array.isArray(c.zh)) {
        for (let j = 0; j < c.zh.length; j++) {
          const alias = c.zh[j];
          // 仅收录非纯 ASCII 且长度 >= 2 的中文别名（ASCII 已由 ISO 分支处理）
          if (alias && alias.length >= 2 && /[\u4E00-\u9FFF]/.test(alias)) {
            ZH_MULTI_MAP[alias] = c.code;
          }
        }
      }
    }
  }
  const ZH_MULTI_ALT = Object.keys(ZH_MULTI_MAP)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const RE_ZH_MULTI_BEFORE = ZH_MULTI_ALT ? new RegExp('(' + ZH_MULTI_ALT + ')\\s*:?\\s*' + NUM_BOUNDED, 'g') : null;
  const RE_ZH_MULTI_AFTER = ZH_MULTI_ALT ? new RegExp(NUM_BOUNDED + '\\s*(' + ZH_MULTI_ALT + ')', 'g') : null;

  // 6) 单字中文口语单位（严禁前置！仅后置，且附带词法排除）
  const ZH_UNIT_MAP = {
    '元': 'CNY',
    '块': 'CNY',
    '刀': 'USD',
    '欧': 'EUR',
    '镑': 'GBP'
  };
  const RE_ZH_UNIT_AFTER = new RegExp(NUM_BOUNDED + '\\s*([元块刀欧镑])', 'g');

  const ZH_UNIT_NEXT_BLOCK = {
    '元': /^[旦年素宵帅首老气凶曲代史宝朝]/,
    '块': /^[屏板砖头木肉地田肌石链硬电铁钢玻璃芯片卡状物]/,
    '刀': /^[片锋刃口法客剑枪]/,
    '欧': /^[洲美亚盟冠姆拉]/,
    '镑': /^[重]/
  };

  /**
   * 在一段文本中提取全部可信价格匹配（返回按 start 升序、无重叠的结果数组）
   */
  function findPriceMatches(rawText, contextStr, env) {
    if (!rawText || typeof rawText !== 'string') return [];
    const norm = normalizeFullWidth(rawText);
    const e = env || {};
    const candidates = [];

    function pushCandidate(start, end, code, numStr, isAmbiguousYen, priority) {
      const value = parseLocalizedNumber(numStr, code);
      if (value === null || !Number.isFinite(value) || value <= 0) return;
      candidates.push({
        start,
        end,
        raw: rawText.slice(start, end),
        code,
        value,
        isAmbiguousYen: Boolean(isAmbiguousYen),
        priority
      });
    }

    let m;

    // 1. 多字符前缀符号（最高优先级 5）
    RE_PREFIXED_SYM_BEFORE.lastIndex = 0;
    while ((m = RE_PREFIXED_SYM_BEFORE.exec(norm)) !== null) {
      const code = resolvePrefixedSymCode(m[1]);
      if (code) pushCandidate(m.index, m.index + m[0].length, code, m[2], false, 5);
    }
    RE_PREFIXED_SYM_AFTER.lastIndex = 0;
    while ((m = RE_PREFIXED_SYM_AFTER.exec(norm)) !== null) {
      const code = resolvePrefixedSymCode(m[2]);
      if (code) pushCandidate(m.index, m.index + m[0].length, code, m[1], false, 5);
    }

    // 2. 图形货币符号（优先级 4）
    RE_GRAPHIC_BEFORE.lastIndex = 0;
    while ((m = RE_GRAPHIC_BEFORE.exec(norm)) !== null) {
      const sym = m[1];
      const mapped = GRAPHIC_SYM_MAP[sym];
      if (!mapped) continue;
      const isYen = mapped === 'YEN_AMBIGUOUS';
      const numVal = parseLocalizedNumber(m[2], isYen ? 'JPY' : mapped);
      if (numVal === null || numVal <= 0) continue;
      const code = isYen ? detectYenOrYuan(m[0], contextStr || rawText, numVal, e) : mapped;
      pushCandidate(m.index, m.index + m[0].length, code, m[2], isYen, 4);
    }
    RE_GRAPHIC_AFTER.lastIndex = 0;
    while ((m = RE_GRAPHIC_AFTER.exec(norm)) !== null) {
      const sym = m[2];
      const mapped = GRAPHIC_SYM_MAP[sym];
      if (!mapped) continue;
      const isYen = mapped === 'YEN_AMBIGUOUS';
      const numVal = parseLocalizedNumber(m[1], isYen ? 'JPY' : mapped);
      if (numVal === null || numVal <= 0) continue;
      const code = isYen ? detectYenOrYuan(m[0], contextStr || rawText, numVal, e) : mapped;
      pushCandidate(m.index, m.index + m[0].length, code, m[1], isYen, 4);
    }

    // 3. 字母/变音符号货币（优先级 4）
    RE_LETTER_SYM_BEFORE.lastIndex = 0;
    while ((m = RE_LETTER_SYM_BEFORE.exec(norm)) !== null) {
      const tok = m[1];
      const numStr = m[2];
      let code = null;
      if (tok === 'RM') code = 'MYR';
      else if (tok === 'Rp' || tok === 'Rp.') code = 'IDR';
      else if (tok === 'zł') code = 'PLN';
      else if (tok === 'Kč') code = 'CZK';
      else if (tok === 'Ft') code = 'HUF';
      else if (tok === 'kr' || tok === 'kr.') code = detectKrCurrency(e);
      else if (tok === 'R') {
        // 南非兰特严格防护：仅匹配带 2 位小数（R 199.99 / R199.99）或 .za 站点 / ZAR 页面元数据
        const hasTwoDec = /[.,]\d{2}$/.test(numStr);
        const isZaEnv = (e.pageCurrency === 'ZAR') || String(e.host || '').toLowerCase().endsWith('.za');
        if (hasTwoDec || isZaEnv) code = 'ZAR';
      }
      if (code) pushCandidate(m.index, m.index + m[0].length, code, numStr, false, 4);
    }
    RE_LETTER_SYM_AFTER.lastIndex = 0;
    while ((m = RE_LETTER_SYM_AFTER.exec(norm)) !== null) {
      const numStr = m[1];
      const tok = m[2];
      let code = null;
      if (tok === 'RM') code = 'MYR';
      else if (tok === 'zł') code = 'PLN';
      else if (tok === 'Kč') code = 'CZK';
      else if (tok === 'Ft') code = 'HUF';
      else if (tok === 'kr' || tok === 'kr.') code = detectKrCurrency(e);
      if (code) pushCandidate(m.index, m.index + m[0].length, code, numStr, false, 4);
    }

    // 4. 严格大写 3 字母 ISO 代码（优先级 3）
    RE_ISO_BEFORE.lastIndex = 0;
    while ((m = RE_ISO_BEFORE.exec(norm)) !== null) {
      const rawCode = m[1];
      const numStr = m[2];
      const code = rawCode === 'RMB' ? 'CNY' : rawCode;
      const afterStr = norm.slice(m.index + m[0].length, m.index + m[0].length + 24);
      // 拦截 PHP 8.3 / PHP 7.4 等编程语言版本号
      if (code === 'PHP' && (/^[1-9]\.\d$/.test(numStr) || /^\s*(?:version|release|-fpm|-cli)/i.test(afterStr))) {
        continue;
      }
      // 拦截全大写标题 TRY 14 DAYS 等
      if (code === 'TRY' && /^\s*(?:days?|weeks?|months?|hours?|minutes?|times?|free|now|for)\b/i.test(afterStr)) {
        continue;
      }
      pushCandidate(m.index, m.index + m[0].length, code, numStr, false, 3);
    }
    RE_ISO_AFTER.lastIndex = 0;
    while ((m = RE_ISO_AFTER.exec(norm)) !== null) {
      const numStr = m[1];
      const rawCode = m[2];
      const code = rawCode === 'RMB' ? 'CNY' : rawCode;
      pushCandidate(m.index, m.index + m[0].length, code, numStr, false, 3);
    }

    // 5. 多字中文全称（优先级 3）
    if (RE_ZH_MULTI_BEFORE) {
      RE_ZH_MULTI_BEFORE.lastIndex = 0;
      while ((m = RE_ZH_MULTI_BEFORE.exec(norm)) !== null) {
        const code = ZH_MULTI_MAP[m[1]];
        if (code) pushCandidate(m.index, m.index + m[0].length, code, m[2], false, 3);
      }
    }
    if (RE_ZH_MULTI_AFTER) {
      RE_ZH_MULTI_AFTER.lastIndex = 0;
      while ((m = RE_ZH_MULTI_AFTER.exec(norm)) !== null) {
        const code = ZH_MULTI_MAP[m[2]];
        if (code) pushCandidate(m.index, m.index + m[0].length, code, m[1], false, 3);
      }
    }

    // 6. 单字中文口语单位（仅后置，优先级 2，严格排除非价格词组）
    RE_ZH_UNIT_AFTER.lastIndex = 0;
    while ((m = RE_ZH_UNIT_AFTER.exec(norm)) !== null) {
      const numStr = m[1];
      const unit = m[2];
      const code = ZH_UNIT_MAP[unit];
      if (!code) continue;

      const beforeSlice = norm.slice(Math.max(0, m.index - 6), m.index);
      const afterSlice = norm.slice(m.index + m[0].length, m.index + m[0].length + 4);

      if (unit === '元' && /(?:公元|西元|纪元|前)\s*$/.test(beforeSlice)) continue;
      if (ZH_UNIT_NEXT_BLOCK[unit] && ZH_UNIT_NEXT_BLOCK[unit].test(afterSlice)) continue;

      pushCandidate(m.index, m.index + m[0].length, code, numStr, false, 2);
    }

    if (candidates.length <= 1) return candidates;

    // 排序消重：优先长度更长 / 优先级更高 / 靠左
    candidates.sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      const lenDiff = (b.end - b.start) - (a.end - a.start);
      if (lenDiff !== 0) return lenDiff;
      return b.priority - a.priority;
    });

    const resolved = [];
    for (let i = 0; i < candidates.length; i++) {
      const cur = candidates[i];
      let overlaps = false;
      for (let j = 0; j < resolved.length; j++) {
        const prev = resolved[j];
        if (cur.start < prev.end && cur.end > prev.start) {
          // 若当前完全包裹已选或优先级更高且更长，替换之
          const curLen = cur.end - cur.start;
          const prevLen = prev.end - prev.start;
          if ((curLen > prevLen && cur.priority >= prev.priority) || (curLen === prevLen && cur.priority > prev.priority)) {
            resolved[j] = cur;
          }
          overlaps = true;
          break;
        }
      }
      if (!overlaps) resolved.push(cur);
    }

    resolved.sort((a, b) => a.start - b.start);
    return resolved;
  }

  function parseSinglePrice(text, contextStr, env) {
    const matches = findPriceMatches(text, contextStr, env);
    return matches.length > 0 ? matches[0] : null;
  }

  /**
   * 纯数字匹配（用于划选手动模式兜底，支持欧式与千分位）
   */
  const PURE_NUM_RE = new RegExp('^\\s*(' + NUM_CORE + ')\\s*$');
  function parsePureNumber(text, currencyHint) {
    if (!text || typeof text !== 'string') return null;
    const m = text.match(PURE_NUM_RE);
    if (!m) return null;
    const val = parseLocalizedNumber(m[1], currencyHint);
    return (val !== null && Number.isFinite(val) && val > 0) ? val : null;
  }

  // ---------- 结构化 DOM 价格提取器（DIAG-04 / DIAG-05） ----------

  const HIDDEN_CLASS_RE = /\b(?:a-offscreen|sr-only|visually-hidden|screen-reader-text|screenreader|offscreen)\b/i;
  const FRACTION_CLASS_RE = /(?:fraction|cents?|decimal|super|minor|sup-price|price-dec)/i;
  const STRUCK_TAGS = new Set(['DEL', 'S', 'STRIKE']);

  function getClassString(el) {
    if (!el) return '';
    if (typeof el.className === 'string') return el.className;
    if (el.getAttribute) return el.getAttribute('class') || '';
    return '';
  }

  function isVisuallyHiddenElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const cls = getClassString(el);
    if (cls && HIDDEN_CLASS_RE.test(cls)) return true;
    if (el.hidden === true) return true;
    if (el.style) {
      if (el.style.display === 'none' || el.style.visibility === 'hidden') return true;
    }
    if (typeof getComputedStyle === 'function' && el.ownerDocument && el.ownerDocument.defaultView) {
      try {
        const cs = el.ownerDocument.defaultView.getComputedStyle(el);
        if (cs) {
          if (cs.display === 'none' || cs.visibility === 'hidden') return true;
          const w = parseFloat(cs.width);
          const h = parseFloat(cs.height);
          if (w <= 1 && h <= 1 && cs.overflow === 'hidden') return true;
        }
      } catch (e) {
        // 忽略脱离文档的节点
      }
    }
    return false;
  }

  function isStruckElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || '').toUpperCase();
    if (STRUCK_TAGS.has(tag)) return true;
    if (el.style && typeof el.style.textDecoration === 'string' && el.style.textDecoration.includes('line-through')) {
      return true;
    }
    return false;
  }

  /**
   * 结构化提取元素可见价格文本（DIAG-04 + DIAG-05）：
   * 1. 跳过 .fx-badge、script/style 及视觉隐藏子节点（.a-offscreen / .sr-only / display:none）
   * 2. 当外层非划线元素时，排除内部 <del>/<s>/<strike> 划线原价
   * 3. 识别整数后紧跟的 2 位 <sup> / .fraction / .cents 小数节点，自动补齐小数点 '.' 防放大 100 倍
   */
  function extractStructuredPriceText(rootEl) {
    if (!rootEl) return '';
    const rootIsStruck = isStruckElement(rootEl);
    let out = '';

    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        out += node.nodeValue || '';
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = (node.tagName || '').toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') return;

      const cls = getClassString(node);
      if (cls && /\bfx-badge\b/.test(cls)) return;
      if (node !== rootEl && isVisuallyHiddenElement(node)) return;
      if (node !== rootEl && !rootIsStruck && isStruckElement(node)) return;

      const isFractionNode = node !== rootEl && (tag === 'SUP' || FRACTION_CLASS_RE.test(cls));
      if (isFractionNode) {
        const inner = (node.textContent || '').trim();
        if (/^\d{2}$/.test(inner)) {
          const trimmedRight = out.replace(/\s+$/, '');
          if (/\d$/.test(trimmedRight) && !/[.,]$/.test(trimmedRight)) {
            out = trimmedRight + '.' + inner;
            return;
          }
        }
      }

      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i]);
      }
    }

    walk(rootEl);
    return out.replace(/\s+/g, ' ').trim();
  }

  /**
   * 校验容器提取文本是否主要由价格构成（DIAG-06：替换固定 8 字符差）
   * 去除常见价格前后缀（起/税込/税抜/含税/包邮/每件/mo/month/yr/from/approx/~）后判断有效占比
   */
  const PRICE_AFFIX_RE = /(?:起|税込|税抜|含税|包邮|到手价|券后|现价|售价|约|仅售|低至|每件|每月|每年|\/mo(?:nth)?|\/yr|\/year|\/wk|\/week|per\s+(?:month|year|day|item)|each|from|starting\s+at|approx\.?|only|now|[~～+()（）【】[\]:：·•\-–—])/gi;

  function isPriceContainerTextValid(fullText, matchedRaw) {
    if (!fullText || !matchedRaw) return false;
    const strippedFull = fullText.replace(PRICE_AFFIX_RE, '').replace(/\s+/g, '');
    const strippedRaw = matchedRaw.replace(/\s+/g, '');
    if (!strippedFull) return false;
    const extraLen = Math.max(0, strippedFull.length - strippedRaw.length);
    if (extraLen <= 6) return true;
    return (strippedRaw.length / strippedFull.length) >= 0.55;
  }

  function extractStructuredPrice(rootEl, env) {
    const text = extractStructuredPriceText(rootEl);
    if (!text || text.length > 80) return null;
    const matches = findPriceMatches(text, text, env);
    if (matches.length !== 1) return null;
    const info = matches[0];
    if (!isPriceContainerTextValid(text, info.raw)) return null;
    return {
      text,
      info
    };
  }

  const api = {
    normalizeFullWidth,
    parseLocalizedNumber,
    isJapaneseHost,
    isChineseHost,
    extractPageCurrencyHint,
    samplePageHasJapaneseKana,
    detectYenOrYuan,
    findPriceMatches,
    parseSinglePrice,
    parsePureNumber,
    isVisuallyHiddenElement,
    isStruckElement,
    extractStructuredPriceText,
    isPriceContainerTextValid,
    extractStructuredPrice
  };

  root.FXParser = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
