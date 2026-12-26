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
  // RUB 跨境站常见点千分位，补入集合；严禁加入 CHF/ZAR 防误伤点小数
  const EURO_DOT_THOUSAND_CODES = new Set([
    'EUR', 'PLN', 'CZK', 'HUF', 'DKK', 'SEK', 'NOK',
    'IDR', 'VND', 'CLP', 'BRL', 'TRY', 'RUB'
  ]);

  /**
   * 本地化数字解析（DIAG-10 + v1.8.0 量级后缀 / 欧式整元横线 / 微单价 6 位小数 / 瑞郎撇号逗号修复）
   * 兼容：
   * - 英美：1,299.50 / 1,299 / 19.99 / 0.00025
   * - 欧式：1.299,50 / 19,99 / 1.299.000,50 / 1.299（欧式币种）/ 19,- / 1.299,-
   * - 空格/窄不换行空格千分位：1 299 / 1\u00A0299,50 / 1\u202F299.50（脏串 12 34 拒收）
   * - 瑞郎撇号：1'299.50 / 1'299,50 / 1\u2019299.50 / 1'299.-
   * - 印度 2-2-3：1,23,456 / 12,34,567.89（拒收 12,34.56 错位串）
   * - 前导零逗号小数：0,125 -> 0.125（根治 1000× 放大）
   * - 量级后缀：120K / 1.5M / 2.4B / 1,280万 / 5亿
   */
  function parseLocalizedNumber(numStr, currencyHint) {
    if (typeof numStr !== 'string') return null;
    const trimmed = numStr.trim();
    if (!trimmed) return null;

    // 1. 可选量级后缀提取（严守首尾为数字，防误吃非数值文本）
    let stem = trimmed;
    let multiplier = 1;
    const magMatch = stem.match(/^(\d(?:.*\d)?)(?:\s*(万|萬|亿|億)|([bB][nN]|[mM][nN]|[kKmMbB]))$/);
    if (magMatch) {
      stem = magMatch[1].trim();
      const unit = (magMatch[2] || magMatch[3] || '').toLowerCase();
      if (unit === 'k') multiplier = 1e3;
      else if (unit === 'm' || unit === 'mn') multiplier = 1e6;
      else if (unit === 'b' || unit === 'bn') multiplier = 1e9;
      else if (unit === '万' || unit === '萬') multiplier = 1e4;
      else if (unit === '亿' || unit === '億') multiplier = 1e8;
    }

    // 2. 欧洲/瑞士/北欧整元尾部横线归一（19,- / 1.299,- / 49.- / 49.– / 199:-）
    if (/,[\-\u2013\u2014]$/.test(stem)) {
      stem = stem.replace(/,[\-\u2013\u2014]$/, ',00');
    } else if (/\.[\-\u2013\u2014]$/.test(stem)) {
      stem = stem.replace(/\.[\-\u2013\u2014]$/, '.00');
    } else if (/:[\-\u2013\u2014]$/.test(stem)) {
      stem = stem.replace(/:[\-\u2013\u2014]$/, '');
    }

    if (!stem || !/^\d[\d.,\u00A0\u202F '\u2019\u2018]*$/.test(stem)) return null;

    // 瑞郎撇号分支（ASCII 直撇号 + 弯撇号 U+2019/U+2018）：1'299.50 / 1'299,50 / 1\u2019299,50
    if (/['\u2019\u2018]/.test(stem)) {
      if (!/^[1-9]\d{0,2}(?:['\u2019\u2018]\d{3})+(?:[.,]\d{1,6})?$/.test(stem)) return null;
      const apostropheVal = Number(stem.replace(/['\u2019\u2018]/g, '').replace(',', '.')) * multiplier;
      return Number.isFinite(apostropheVal) ? apostropheVal : null;
    }

    // 空格千分位分支：先严格校验再去空白（防 12 34 被静默拼接成 1234）
    let cleaned = stem;
    if (/[\u00A0\u202F ]/.test(cleaned)) {
      if (!/^[1-9]\d{0,2}(?:[\u00A0\u202F ]\d{3})+(?:[.,]\d{1,6})?$/.test(cleaned)) return null;
      cleaned = cleaned.replace(/[\u00A0\u202F ]/g, '');
    }
    if (!cleaned || !/^\d[\d.,]*$/.test(cleaned)) return null;

    const hasDot = cleaned.includes('.');
    const hasComma = cleaned.includes(',');

    let canonical = cleaned;
    if (hasDot && hasComma) {
      const lastDot = cleaned.lastIndexOf('.');
      const lastComma = cleaned.lastIndexOf(',');
      if (lastComma > lastDot) {
        // 欧式：1.299,50 -> 1299.50
        canonical = cleaned.replace(/\./g, '').replace(/,/g, '.');
      } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,6})?$/.test(cleaned)) {
        // 英美：1,299.50 -> 1299.50
        canonical = cleaned.replace(/,/g, '');
      } else if (/^[1-9]\d?(?:,\d{2})*,\d{3}(?:\.\d{1,6})?$/.test(cleaned)) {
        // 印度 2-2-3：1,23,456.78 -> 123456.78（拒收 12,34.56 错位串）
        canonical = cleaned.replace(/,/g, '');
      } else {
        return null;
      }
    } else if (hasComma) {
      if (/^[1-9]\d{0,2}(?:,\d{3})+$/.test(cleaned)) {
        // 英美千分位：1,299 / 1,299,000（首段禁前导零，防 0,125 误判 125）
        canonical = cleaned.replace(/,/g, '');
      } else if (/^[1-9]\d?(?:,\d{2})*,\d{3}$/.test(cleaned)) {
        // 印度纯整数 2-2-3：1,23,456 -> 123456
        canonical = cleaned.replace(/,/g, '');
      } else if (/^\d+,\d{1,6}$/.test(cleaned)) {
        // 欧式小数：19,99 / 1299,5 / 0,125 / 0,00029（上限放宽至 6 位支持微单价与汇率回环）
        canonical = cleaned.replace(',', '.');
      } else {
        return null;
      }
    } else if (hasDot) {
      if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(cleaned)) {
        // 多段欧式千分位：1.299.000
        canonical = cleaned.replace(/\./g, '');
      } else if (/^[1-9]\d{0,2}\.\d{3}$/.test(cleaned) && currencyHint && EURO_DOT_THOUSAND_CODES.has(currencyHint)) {
        // 单段欧式千分位：1.299 € / Rp 50.000 / 97.500 CLP（CHF/ZAR 严禁加入）
        canonical = cleaned.replace(/\./g, '');
      } else if (/^\d+\.\d{1,6}$/.test(cleaned)) {
        canonical = cleaned;
      } else {
        return null;
      }
    }

    const val = Number(canonical) * multiplier;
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

  const TEXT_SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE', 'HEAD', 'TITLE']);
  const CN_PAGE_SIGNAL_RE = /(?:的|了|是|在|这|那|个|您|我们|选择|方案|套餐|版本|订阅|会员|立即|开通|购买|下单|购物|结算|免费|试用|包含|支持|功能|存储|每月|每年|按月|按年|原价|现价|售价|特价|折后|优惠|立减|满减|券后|到手|包邮|运费|人民币|月付|年付|首月|首年|标准|专业|旗舰|企业|个人|基础|高级|无限|查看|详情|权益|服务|价格|定价|商品|单价|总价|合计|应付|实付|支付|付款|充值|续费|买断)/g;
  const BARE_YEN_PREFIX_RE = /(?<![A-Za-z])(?:(CN|JP)\s*)?¥\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d.,])/gi;
  const BARE_YEN_SUFFIX_RE = /(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*¥(?![A-Za-z])/g;

  function isFxUiNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.hasAttribute && node.hasAttribute('data-fx-ui')) return true;
    const cls = getClassString(node);
    return Boolean(cls && /\b(?:fx-badge|fx-card)\b/.test(cls));
  }

  /**
   * 采样纯净节点文本（剔除 [data-fx-ui] / .fx-badge / script / style / svg）
   */
  function extractCleanText(rootNode, maxChars) {
    if (!rootNode) return '';
    const limit = (typeof maxChars === 'number' && maxChars > 0) ? maxChars : 16000;
    const startNode = (rootNode.nodeType === 9) ? (rootNode.body || rootNode.documentElement) : rootNode;
    if (!startNode) return '';

    let out = '';
    function walk(node) {
      if (!node || out.length >= limit) return;
      if (node.nodeType === 3) {
        const val = node.nodeValue;
        if (val) out += val;
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = (node.tagName || '').toUpperCase();
      if (TEXT_SKIP_TAGS.has(tag)) return;
      if (isFxUiNode(node)) return;

      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i]);
        if (out.length >= limit) break;
      }
    }

    try {
      walk(startNode);
    } catch (e) {
      return '';
    }
    return out.length > limit ? out.slice(0, limit) : out;
  }

  function samplePageHasJapaneseKana(doc) {
    if (!doc || !doc.body) return false;
    try {
      const text = extractCleanText(doc.body, 4000);
      const matches = text.match(/[\u3040-\u309F\u30A0-\u30FF]/g);
      return Boolean(matches && matches.length >= 6);
    } catch (e) {
      return false;
    }
  }

  /**
   * 页面语言与裸 ¥ 币种一致性画像（v1.4.1）
   * - 剔除扩展自身 [data-fx-ui] / script / style 后采样语言特征与裸 ¥ 分布
   * - 纯中文页面（含无 lang 属性场景）标记 pageHasChinese=true，防止 >=1000 误判 JPY
   * - 非中文页面（如英文日本区 Google One）基于同页整数裸 ¥ 分布推断 pageYenHint='JPY'
   */
  function samplePageYenProfile(docOrRoot, baseEnv) {
    const empty = {
      pageHasKana: false,
      pageHasChinese: false,
      pageYenHint: null,
      bareYenCount: 0,
      bareYenIntGe1000Count: 0,
      bareYenDecimalCount: 0
    };
    if (!docOrRoot) return empty;

    const sampled = extractCleanText(docOrRoot, 16000);
    if (!sampled) return empty;

    const norm = normalizeFullWidth(sampled);
    const kanaMatches = norm.match(/[\u3040-\u309F\u30A0-\u30FF]/g);
    const kanaCount = kanaMatches ? kanaMatches.length : 0;
    const pageHasKana = kanaCount >= 6;

    const hanziMatches = norm.match(/[\u4E00-\u9FFF]/g);
    const hanziCount = hanziMatches ? hanziMatches.length : 0;

    const latinMatches = norm.match(/[A-Za-z]/g);
    const latinCount = latinMatches ? latinMatches.length : 0;

    const hasExplicitJpy = /JP\s*¥|\bJPY\b|日元|日币|税込|税抜|円/.test(norm);
    const cnSignalMatches = norm.match(CN_PAGE_SIGNAL_RE);
    const cnSignalHits = cnSignalMatches ? cnSignalMatches.length : 0;

    const pageHasChinese = !pageHasKana && !hasExplicitJpy && (
      (hanziCount >= 6 && cnSignalHits >= 2) ||
      (hanziCount >= 16 && hanziCount > latinCount * 0.25 && kanaCount === 0)
    );

    let bareYenCount = 0;
    let bareYenIntGe1000Count = 0;
    let bareYenDecimalCount = 0;

    const recordBareYen = (numStr) => {
      const val = parseLocalizedNumber(numStr, 'JPY');
      if (val === null || !Number.isFinite(val) || val <= 0) return;
      bareYenCount++;
      if (/\.\d{1,2}$/.test(numStr)) {
        bareYenDecimalCount++;
      } else if (val >= 1000) {
        bareYenIntGe1000Count++;
      }
    };

    let m;
    BARE_YEN_PREFIX_RE.lastIndex = 0;
    while ((m = BARE_YEN_PREFIX_RE.exec(norm)) !== null) {
      if (m[1]) continue; // 跳过显式 CN¥ / JP¥
      recordBareYen(m[2]);
    }
    BARE_YEN_SUFFIX_RE.lastIndex = 0;
    while ((m = BARE_YEN_SUFFIX_RE.exec(norm)) !== null) {
      recordBareYen(m[1]);
    }

    const e = baseEnv || {};
    const docLang = String(e.docLang || '').toLowerCase();
    const isJaHost = Boolean(e.isJaHost || isJapaneseHost(e.host));
    const isCnHost = Boolean(e.isCnHost || isChineseHost(e.host));

    let pageYenHint = null;
    if (e.pageCurrency === 'JPY' || e.pageCurrency === 'CNY') {
      pageYenHint = e.pageCurrency;
    } else if (isJaHost || docLang.startsWith('ja') || (pageHasKana && !isCnHost)) {
      pageYenHint = 'JPY';
    } else if (isCnHost || docLang.startsWith('zh') || pageHasChinese) {
      pageYenHint = 'CNY';
    } else {
      const isExplicitNonZhLang = Boolean(docLang && !docLang.startsWith('zh'));
      const isNonChineseText = hanziCount === 0 && latinCount >= 40;
      if (bareYenIntGe1000Count >= 1 && bareYenDecimalCount === 0) {
        pageYenHint = 'JPY';
      } else if ((isExplicitNonZhLang || isNonChineseText) && bareYenCount >= 1 && bareYenDecimalCount === 0) {
        pageYenHint = 'JPY';
      } else if (bareYenDecimalCount >= 1 && bareYenIntGe1000Count === 0) {
        pageYenHint = 'CNY';
      }
    }

    return {
      pageHasKana,
      pageHasChinese,
      pageYenHint,
      bareYenCount,
      bareYenIntGe1000Count,
      bareYenDecimalCount
    };
  }

  /**
   * 智能判定裸 ¥ 为 JPY 或 CNY（DIAG-11 + v1.4.1 页面语言与同页一致性画像）
   */
  function detectYenOrYuan(text, contextStr, numVal, env) {
    const normText = normalizeFullWidth(text || '');
    const e = env || {};

    // 1. 节点显式标记与强语境词最优先
    if (/JP\s*¥|円|日元|日币|\bJPY\b/.test(normText)) return 'JPY';
    if (/CN\s*¥|人民币|\bCNY\b|\bRMB\b/.test(normText)) return 'CNY';

    const combined = normalizeFullWidth((contextStr || '') + ' ' + normText);
    const hasJapaneseKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(combined);
    // 注意：発売元 / 販売元 含「元」，须归入日文词，且移除了裸单字「元」
    const hasJpWords = /(税込|税抜|送料|価格|本体|ポイント|カート|円|発売元|販売元|出荷元|日元|日币|\bJPY\b|JP\s*¥)/.test(combined);
    if (hasJapaneseKana || hasJpWords) {
      return 'JPY';
    }

    const hasCnWords = /(包邮|免运费|现价|售价|原价|券后|到手价|人民币|满减|月销|折后|\d+\s*亿|\bCNY\b|\bRMB\b)/.test(combined);
    if (hasCnWords) {
      return 'CNY';
    }

    // 2. 页面权威结构化元数据、域名、语言与假名采样
    if (e.pageCurrency === 'JPY' || e.pageCurrency === 'CNY') {
      return e.pageCurrency;
    }

    const isJaHost = Boolean(e.isJaHost || isJapaneseHost(e.host));
    const isCnHost = Boolean(e.isCnHost || isChineseHost(e.host));
    const docLang = String(e.docLang || '').toLowerCase();

    if (isJaHost || docLang.startsWith('ja')) {
      return 'JPY';
    }

    // 若浏览器翻译把 lang 改成了 zh，但首屏采样仍有大量假名且非中国站，依然判定为 JPY
    if (e.pageHasKana && !isCnHost) {
      return 'JPY';
    }

    if (isCnHost || docLang.startsWith('zh')) {
      return 'CNY';
    }

    // 3. 纯中文页面防误报红线（无 lang 属性的中文站亦受保护）
    if (e.pageHasChinese) {
      return 'CNY';
    }

    // 4. 同页裸 ¥ 一致性推断（英文/非中文日本区定价页使 ¥720 / ¥725 与 ¥1,280 / ¥2,900 统一判 JPY）
    if (e.pageYenHint === 'JPY' || e.pageYenHint === 'CNY') {
      return e.pageYenHint;
    }

    // 5. 数值启发式兜底：日元通常无小数且基数 >= 1000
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

  const MAX_PARSE_AMOUNT = 99999999999;

  // 严格数字模式（NUM_CORE 不含前后边界）——FXPEEK-I18N-NUMFMT + v1.8.0：
  // 支持印度 2-2-3、瑞郎撇号 3-3、前导零 3~6 位微单价（0.00025）、欧式整元横线（19,- / 49.- / 199:-）与量级后缀（K/M/B/万/亿）；
  // NUM_TAIL_BOUNDED（仅尾边界）/ NUM_BOUNDED（前后双边界）：
  // 尾边界 (?![\d.,]|['\u2019\u2018]\d) 防撇号截断（1'299 不截为 1），
  // 前边界 (?<![\d.,]|\d['\u2019\u2018]) 防组内截断且放行单引号包裹 '$100'。
  const NUM_CORE = '(?:' +
    '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2}|[.,:][\\-\\u2013\\u2014])?' +
    '|\\d{1,2}(?:,\\d{2})*,\\d{3}(?:\\.\\d{1,2})?' +
    '|\\d{1,3}(?:[\'\\u2019\\u2018]\\d{3})+(?:[.,]\\d{1,2}|[.,:][\\-\\u2013\\u2014])?' +
    '|\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2}|[.,:][\\-\\u2013\\u2014])?' +
    '|\\d{1,3}(?:[\\u00A0\\u202F ]\\d{3})+(?:[.,]\\d{1,2}|[.,:][\\-\\u2013\\u2014])?' +
    '|0[.,]\\d{3,6}' +
    '|\\d+(?:[.,]\\d{1,2}|[.,:][\\-\\u2013\\u2014])?' +
  ')(?:\\s*(?:万|萬|亿|億)|(?:[bB][nN]|[mM][nN]|[kKmMbB])(?![A-Za-z]))?';

  const NUM_TAIL_BOUNDED = '(' + NUM_CORE + ')(?![\\d.,]|[\'\\u2019\\u2018]\\d)';
  const NUM_BOUNDED = '(?<![\\d.,]|\\d[\'\\u2019\\u2018])(' + NUM_CORE + ')(?![\\d.,]|[\'\\u2019\\u2018]\\d)';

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
    '원': 'KRW',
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
  const RE_GRAPHIC_AFTER = new RegExp(NUM_BOUNDED + '\\s*([$€£¥円원₩₺₱฿₽₹₫₪])(?![A-Za-z])', 'g');

  // 3) 字母/变音符号货币（RM / Rp / zł / Kč / Ft / kr / R）—— 严格大小写与边界
  // FXPEEK-I18N-NUMFMT：*_BEFORE 改接 NUM_TAIL_BOUNDED（无前置 lookbehind，根治 Rp.50.000 / kr.1.299,50
  // 因符号末尾 '.' 触发 (?<![\\d.,]) 漏识）；新增 SFr.? 前缀严格大写映射 CHF、后置严格大写 TL 映射 TRY。
  const RE_LETTER_SYM_BEFORE = new RegExp('(?<![A-Za-z])(RM|Rp\\.?|SFr\\.?|zł|Kč|Ft|kr\\.?|R)(?![A-Za-z])\\s*' + NUM_TAIL_BOUNDED, 'g');
  const RE_LETTER_SYM_AFTER = new RegExp(NUM_BOUNDED + '\\s*(?<![A-Za-z])(RM|TL|zł|Kč|Ft|kr\\.?)(?![A-Za-z])', 'g');

  // 4) 3 字母 ISO 代码 —— 严格区分大小写（禁止 'i' 标志，杜绝 Try 14 days / rub 2 / php 8.3）
  const ISO_CODES = (FXCurrencies ? FXCurrencies.ALL_CURRENCIES.map((c) => c.code) : ['USD', 'CNY', 'EUR'])
    .concat(['RMB'])
    .sort((a, b) => b.length - a.length);
  const ISO_ALT = ISO_CODES.join('|');
  const RE_ISO_BEFORE = new RegExp('(?<![A-Za-z])(' + ISO_ALT + ')(?![A-Za-z])\\s*:?\\s*' + NUM_BOUNDED, 'g');
  const RE_ISO_AFTER = new RegExp(NUM_BOUNDED + '\\s*(?<![A-Za-z])(' + ISO_ALT + ')(?![A-Za-z])', 'g');

  // 4b) 复合 ISO + 符号（priority 6，根治 HKD$120 漏识及 HKD $120 / $120 CAD / $9.990 CLP 误判 USD）
  const DOLLAR_COMPAT_ISOS = new Set(['USD', 'CAD', 'AUD', 'HKD', 'TWD', 'SGD', 'NZD', 'MXN', 'CLP', 'BRL']);
  const YEN_COMPAT_ISOS = new Set(['JPY', 'CNY']);
  const POUND_COMPAT_ISOS = new Set(['GBP', 'EGP']);
  const KR_COMPAT_ISOS = new Set(['SEK', 'NOK', 'DKK']);
  const NATIVE_SYM_ISO_MAP = {
    '€': 'EUR',
    '₩': 'KRW',
    '원': 'KRW',
    '円': 'JPY',
    '₺': 'TRY',
    '₱': 'PHP',
    '฿': 'THB',
    '₽': 'RUB',
    '₹': 'INR',
    '₫': 'VND',
    '₪': 'ILS',
    'Rp': 'IDR',
    'Rp.': 'IDR',
    'RM': 'MYR',
    'zł': 'PLN',
    'Kč': 'CZK',
    'Ft': 'HUF',
    'R': 'ZAR',
    'SFr': 'CHF',
    'SFr.': 'CHF'
  };

  function resolveIsoAndSymbol(isoRaw, symRaw) {
    const iso = isoRaw === 'RMB' ? 'CNY' : isoRaw;
    const sym = String(symRaw || '').replace(/\s+/g, '');
    if (!iso || !sym) return null;
    if (sym === '$') return DOLLAR_COMPAT_ISOS.has(iso) ? iso : null;
    const prefCode = resolvePrefixedSymCode(sym);
    if (prefCode) return prefCode === iso ? iso : null;
    if (sym === '¥') return YEN_COMPAT_ISOS.has(iso) ? iso : null;
    if (sym === '£') return POUND_COMPAT_ISOS.has(iso) ? iso : null;
    if (sym === 'kr' || sym === 'kr.') return KR_COMPAT_ISOS.has(iso) ? iso : null;
    if (Object.prototype.hasOwnProperty.call(NATIVE_SYM_ISO_MAP, sym)) {
      return NATIVE_SYM_ISO_MAP[sym] === iso ? iso : null;
    }
    return null;
  }

  const COMPAT_SYM_ALT = PREFIXED_SYM_ALT + '|SFr\\.?|Rp\\.?|RM|zł|Kč|Ft|kr\\.?|[$€£¥₩₺₱฿₽₹₫₪R]';
  const RE_ISO_SYM_BEFORE = new RegExp('(?<![A-Za-z])(' + ISO_ALT + ')\\s*(' + COMPAT_SYM_ALT + ')\\s*' + NUM_TAIL_BOUNDED, 'g');
  const RE_SYM_ISO_AFTER = new RegExp('(?<![A-Za-z])(' + COMPAT_SYM_ALT + ')\\s*' + NUM_TAIL_BOUNDED + '\\s*(?<![A-Za-z])(' + ISO_ALT + ')(?![A-Za-z])', 'g');
  const RE_KR_ISO_AFTER = new RegExp(NUM_BOUNDED + '\\s*(kr\\.?)\\s*(SEK|NOK|DKK)(?![A-Za-z])', 'g');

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
      if (value === null || !Number.isFinite(value) || value <= 0 || value > MAX_PARSE_AMOUNT) return;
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

    // 0. 复合 ISO + 符号 / 符号 + 数字 + ISO / kr + ISO（最高优先级 6）
    RE_ISO_SYM_BEFORE.lastIndex = 0;
    while ((m = RE_ISO_SYM_BEFORE.exec(norm)) !== null) {
      const resolved = resolveIsoAndSymbol(m[1], m[2]);
      if (resolved) pushCandidate(m.index, m.index + m[0].length, resolved, m[3], false, 6);
    }
    RE_SYM_ISO_AFTER.lastIndex = 0;
    while ((m = RE_SYM_ISO_AFTER.exec(norm)) !== null) {
      const resolved = resolveIsoAndSymbol(m[3], m[1]);
      if (resolved) pushCandidate(m.index, m.index + m[0].length, resolved, m[2], false, 6);
    }
    RE_KR_ISO_AFTER.lastIndex = 0;
    while ((m = RE_KR_ISO_AFTER.exec(norm)) !== null) {
      const resolved = resolveIsoAndSymbol(m[3], m[2]);
      if (resolved) pushCandidate(m.index, m.index + m[0].length, resolved, m[1], false, 6);
    }

    // 1. 多字符前缀符号（优先级 5）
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
      else if (tok === 'SFr' || tok === 'SFr.') code = 'CHF';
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
      else if (tok === 'TL') {
        // 严格大写 TL -> TRY：复用 TRY 英文停用词防护（防全大写标题误报）
        const tlAfterStr = norm.slice(m.index + m[0].length, m.index + m[0].length + 24);
        if (/^\s*(?:days?|weeks?|months?|hours?|minutes?|times?|free|now|for)\b/i.test(tlAfterStr)) continue;
        code = 'TRY';
      }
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

  const HIDDEN_CLASS_RE = /\b(?:a-offscreen|sr-only|visually-hidden|visuallyhidden|screen-reader-text|screenreader|offscreen|u-vh|cdk-visually-hidden|MuiVisuallyHidden-root|tw-sr-only|assistive-text|for-screen-readers)\b/i;
  const FRACTION_CLASS_RE = /(?:fraction|cents?|decimal|super|minor|sup-price|price-dec)/i;
  const STRUCK_TAGS = new Set(['DEL', 'S', 'STRIKE']);
  const A11Y_SKIP_SIB_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'IMG']);
  const UNIT_EXPANSION_PAIRS = [
    [/^(?:per\s+month|a\s+month|monthly)$/i, /^\/(?:mo\.?|month|mth)$/i],
    [/^(?:per\s+year|a\s+year|yearly|annually)$/i, /^\/(?:yr\.?|year)$/i],
    [/^(?:per\s+week|a\s+week|weekly)$/i, /^\/(?:wk\.?|week)$/i],
    [/^(?:per\s+day|a\s+day|daily)$/i, /^\/(?:day|d)$/i],
    [/^(?:per\s+hour|an\s+hour|hourly)$/i, /^\/(?:hr\.?|hour|h)$/i],
    [/^(?:per\s+user|per\s+seat|per\s+member)$/i, /^\/(?:user|seat|member)$/i],
    [/^(?:each|per\s+item)$/i, /^\/(?:ea\.?|item)$/i],
    [/^每月$/, /^\/月$/],
    [/^每年$/, /^\/年$/]
  ];

  function getClassString(el) {
    if (!el) return '';
    if (typeof el.className === 'string') return el.className;
    if (el.getAttribute) return el.getAttribute('class') || '';
    return '';
  }

  function isHiddenOverflow(val) {
    return val === 'hidden' || val === 'clip';
  }

  function isZeroClipRect(clipVal) {
    if (!clipVal || typeof clipVal !== 'string') return false;
    const v = clipVal.trim();
    if (/^rect\(\s*0(?:px)?\s*,?\s*0(?:px)?\s*,?\s*0(?:px)?\s*,?\s*0(?:px)?\s*\)$/i.test(v)) return true;
    if (/^rect\(\s*1px\s*,?\s*1px\s*,?\s*1px\s*,?\s*1px\s*\)$/i.test(v)) return true;
    return false;
  }

  function isZeroClipPath(cpVal) {
    if (!cpVal || typeof cpVal !== 'string') return false;
    const v = cpVal.trim();
    if (!v || v === 'none') return false;
    const insetMatch = v.match(/^inset\(([^)]+)\)$/i);
    if (insetMatch) {
      const parts = insetMatch[1].trim().split(/\s+/);
      const pct = parts.map((p) => (/^\d+(?:\.\d+)?%$/.test(p) ? parseFloat(p) : NaN));
      if (parts.length === 1 && pct[0] >= 50) return true;
      if (parts.length === 2 && (pct[0] >= 50 || pct[1] >= 50)) return true;
      if (parts.length === 3 && (pct[1] >= 50 || (pct[0] + pct[2] >= 100))) return true;
      if (parts.length >= 4 && ((pct[0] + pct[2] >= 100) || (pct[1] + pct[3] >= 100))) return true;
    }
    if (/^circle\(\s*0(?:px|%|em|rem)?(?:\s+at\s+[^)]+)?\s*\)$/i.test(v)) return true;
    if (/^polygon\(\s*(?:0(?:px|%)?\s+0(?:px|%)?\s*,?\s*){3,}\)$/i.test(v)) return true;
    return false;
  }

  function isVisuallyHiddenStyle(styleObj) {
    if (!styleObj) return false;
    if (styleObj.display === 'none' || styleObj.visibility === 'hidden') return true;
    if (isZeroClipRect(styleObj.clip)) return true;
    if (isZeroClipPath(styleObj.clipPath || styleObj.webkitClipPath)) return true;

    const w = parseFloat(styleObj.width);
    const h = parseFloat(styleObj.height);
    if (w <= 1 && h <= 1 && (isHiddenOverflow(styleObj.overflow) || isHiddenOverflow(styleObj.overflowX) || isHiddenOverflow(styleObj.overflowY))) {
      return true;
    }

    const pos = styleObj.position;
    if (pos === 'absolute' || pos === 'fixed') {
      const left = parseFloat(styleObj.left);
      const top = parseFloat(styleObj.top);
      if (left <= -999 || top <= -999) return true;
    }

    const indent = parseFloat(styleObj.textIndent);
    if (indent <= -999 && (isHiddenOverflow(styleObj.overflow) || isHiddenOverflow(styleObj.overflowX))) {
      return true;
    }
    return false;
  }

  function getCachedComputedStyle(el, styleCache) {
    if (!el || el.nodeType !== 1) return null;
    if (styleCache && styleCache.has(el)) {
      return styleCache.get(el);
    }
    let cs = null;
    if (typeof getComputedStyle === 'function' && el.ownerDocument && el.ownerDocument.defaultView) {
      try {
        cs = el.ownerDocument.defaultView.getComputedStyle(el) || null;
      } catch (e) {
        cs = null;
      }
    }
    if (styleCache) {
      styleCache.set(el, cs);
    }
    return cs;
  }

  function isVisuallyHiddenElement(el, styleCache) {
    if (!el || el.nodeType !== 1) return false;
    const cls = getClassString(el);
    if (cls && HIDDEN_CLASS_RE.test(cls)) return true;
    if (el.hidden === true) return true;
    if (el.style && isVisuallyHiddenStyle(el.style)) return true;
    const cs = getCachedComputedStyle(el, styleCache);
    if (cs && isVisuallyHiddenStyle(cs)) return true;
    return false;
  }

  function isUnitExpansionPair(srText, visText) {
    for (let i = 0; i < UNIT_EXPANSION_PAIRS.length; i++) {
      const [srRe, visRe] = UNIT_EXPANSION_PAIRS[i];
      if (srRe.test(srText) && visRe.test(visText)) return true;
    }
    return false;
  }

  /**
   * 无障碍双轨屏幕阅读器兄弟节点判定（v1.4.1）：
   * 如 <span class="LTeuze"><span class="iaQerf">Instead of ¥725</span><span aria-hidden="true">¥725</span></span>
   * 当 el 无 aria-hidden="true"，且同父级存在非 [data-fx-ui]、带 aria-hidden="true" 且视觉可见的兄弟节点时，
   * 若两者包含相同数值价格或属于单位展开对（"per month" vs "/mo"），判 el 为屏幕阅读器专轨并跳过，防止重复插标。
   */
  function isA11yScreenReaderTwin(el, styleCache) {
    if (!el || el.nodeType !== 1) return false;
    if (isFxUiNode(el)) return false;
    const selfAriaHidden = el.getAttribute ? String(el.getAttribute('aria-hidden') || '').toLowerCase() : '';
    if (selfAriaHidden === 'true') return false;

    const parent = el.parentElement;
    if (!parent || !parent.children || parent.children.length < 2) return false;

    const elText = extractCleanText(el, 160).replace(/\s+/g, ' ').trim();
    if (!elText || elText.length > 120) return false;

    const nonFxChildren = [];
    for (let i = 0; i < parent.children.length; i++) {
      const ch = parent.children[i];
      if (!ch || ch.nodeType !== 1) continue;
      if (isFxUiNode(ch)) continue;
      const tag = (ch.tagName || '').toUpperCase();
      if (A11Y_SKIP_SIB_TAGS.has(tag)) continue;
      nonFxChildren.push(ch);
    }

    const selfIdx = nonFxChildren.indexOf(el);
    if (selfIdx === -1 || nonFxChildren.length < 2) return false;

    const siblingsToCheck = [];
    if (nonFxChildren.length <= 6) {
      for (let i = 0; i < nonFxChildren.length; i++) {
        if (i !== selfIdx) siblingsToCheck.push(nonFxChildren[i]);
      }
    } else {
      if (selfIdx > 0) siblingsToCheck.push(nonFxChildren[selfIdx - 1]);
      if (selfIdx + 1 < nonFxChildren.length) siblingsToCheck.push(nonFxChildren[selfIdx + 1]);
    }

    let elMatches = null;
    for (let i = 0; i < siblingsToCheck.length; i++) {
      const sib = siblingsToCheck[i];
      const sibAriaHidden = sib.getAttribute ? String(sib.getAttribute('aria-hidden') || '').toLowerCase() : '';
      if (sibAriaHidden !== 'true') continue;
      if (isVisuallyHiddenElement(sib, styleCache)) continue;

      const sibText = extractCleanText(sib, 160).replace(/\s+/g, ' ').trim();
      if (!sibText || sibText.length > 120) continue;

      if (isUnitExpansionPair(elText, sibText)) return true;

      if (elMatches === null) {
        elMatches = findPriceMatches(elText, elText, {});
      }
      if (elMatches.length === 0) continue;

      const sibMatches = findPriceMatches(sibText, sibText, {});
      if (sibMatches.length === elMatches.length) {
        let sameValues = true;
        for (let k = 0; k < elMatches.length; k++) {
          if (Math.abs(elMatches[k].value - sibMatches[k].value) >= 1e-6) {
            sameValues = false;
            break;
          }
        }
        if (sameValues) return true;
      }
    }

    return false;
  }

  function isStruckElement(el, styleCache) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || '').toUpperCase();
    if (STRUCK_TAGS.has(tag)) return true;
    if (el.style) {
      if (typeof el.style.textDecoration === 'string' && el.style.textDecoration.includes('line-through')) {
        return true;
      }
      if (typeof el.style.textDecorationLine === 'string' && el.style.textDecorationLine.includes('line-through')) {
        return true;
      }
    }
    const cs = getCachedComputedStyle(el, styleCache);
    if (cs) {
      const tdl = cs.textDecorationLine || cs.textDecoration || '';
      if (typeof tdl === 'string' && tdl.includes('line-through')) return true;
    }
    return false;
  }

  function appendFractionOrText(out, inner, isFractionNode, hasSpaceBefore) {
    if (isFractionNode && /^\d{2}$/.test(inner)) {
      const trimmedRight = out.replace(/\s+$/, '');
      if (/[.,]$/.test(trimmedRight)) {
        return trimmedRight + inner;
      }
      if (/\d$/.test(trimmedRight)) {
        const isDotGrouped = /\d\.\d{3}$/.test(trimmedRight);
        const isSpaceGrouped = !isDotGrouped && !/(?:CHF|SFr\.?)\s[^\d]*$/.test(trimmedRight) &&
          /\d[\u00A0\u202F ]\d{3}$/.test(trimmedRight);
        return trimmedRight + (isDotGrouped || isSpaceGrouped ? ',' : '.') + inner;
      }
    }
    if (hasSpaceBefore && out && !/\s$/.test(out)) {
      return out + ' ' + inner;
    }
    return out + inner;
  }

  /**
   * 结构化提取元素可见价格文本（DIAG-04 + DIAG-05 + v1.4.1 + v1.8.0 早停短路与样式缓存）：
   * 1. 跳过 .fx-badge、script/style、视觉隐藏子节点及无障碍双轨屏幕阅读器兄弟节点
   * 2. 当外层非划线元素时，排除内部 <del>/<s>/<strike> 及 CSS line-through 划线原价
   * 3. 识别整数后紧跟的 2 位 <sup> / .fraction / .cents 小数节点，自动补齐小数点 '.' 防放大 100 倍
   */
  function extractStructuredPriceText(rootEl, opts) {
    if (!rootEl) return '';
    const maxLen = (opts && typeof opts.maxLen === 'number' && opts.maxLen > 0) ? opts.maxLen : 0;
    const styleCache = (opts && opts.styleCache) || null;
    const rootIsStruck = isStruckElement(rootEl, styleCache);
    let out = '';
    let aborted = false;

    function walk(node) {
      if (!node || aborted) return;
      if (node.nodeType === 3) {
        out += node.nodeValue || '';
        if (maxLen > 0 && out.length > maxLen) aborted = true;
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = (node.tagName || '').toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') return;

      const cls = getClassString(node);
      if (isFxUiNode(node)) return;
      if (node !== rootEl && (isVisuallyHiddenElement(node, styleCache) || isA11yScreenReaderTwin(node, styleCache))) return;
      if (node !== rootEl && !rootIsStruck && isStruckElement(node, styleCache)) return;

      // FXPEEK-I18N-NUMFMT：SUP / 小数类节点始终视为小数；普通 2 位 <span> 仅在紧贴前序数字或紧跟 [.,] 后才视为小数节点
      const inner = (node.textContent || '').trim();
      const isExplicitFraction = tag === 'SUP' || FRACTION_CLASS_RE.test(cls);
      const isPlainSpanFraction = tag === 'SPAN' && !isExplicitFraction && (/\d$/.test(out) || /[.,]\s*$/.test(out));
      const isFractionNode = node !== rootEl && /^\d{2}$/.test(inner) && (
        isExplicitFraction || isPlainSpanFraction
      );
      if (isFractionNode) {
        out = appendFractionOrText(out, inner, true, false);
        if (maxLen > 0 && out.length > maxLen) aborted = true;
        return;
      }

      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i]);
        if (aborted) return;
      }
    }

    walk(rootEl);
    if (aborted) return '';
    return out.replace(/\s+/g, ' ').trim();
  }

  /**
   * 校验容器提取文本是否主要由价格构成（DIAG-06：替换固定 8 字符差 + v1.8.0 SaaS/VPS 计费短语）
   * 去除常见价格前后缀（起/税込/税抜/含税/包邮/每件/mo/month/yr/billed annually/excl. VAT 等）后判断有效占比
   */
  const PRICE_AFFIX_RE = /(?:起|税込|税抜|含税|包邮|到手价|券后|现价|售价|约|仅售|低至|每件|每月|每年|billed\s+(?:annually|yearly|monthly|quarterly)|(?:incl|excl|inc|exc)\.?\s*(?:vat|tax|gst|iva|mwst)\.?|\b(?:vat|tax|gst)\b|save\s+\d+%|\boff\b|\/mo(?:nth)?|\/yr|\/year|\/wk|\/week|\/ay|\/yıl|\/Monat|\/Jahr|\/mois|\/mes|\/mies\.?|(?:per|\/)\s*(?:user|seat|member|month|year|day|hour|item|vcpu|core|gb|tb|mb|instance|node|host|device|domain|site|license|credit|token)s?|each|from|starting\s+at|approx\.?|only|now|[~～+(),（）【】[\]:：·•\-–—])/gi;

  function isPriceContainerTextValid(fullText, matchedRaw) {
    if (!fullText || !matchedRaw) return false;
    const strippedFull = fullText.replace(PRICE_AFFIX_RE, '').replace(/\s+/g, '');
    const strippedRaw = matchedRaw.replace(/\s+/g, '');
    if (!strippedFull) return false;
    const extraLen = Math.max(0, strippedFull.length - strippedRaw.length);
    if (extraLen <= 6) return true;
    return (strippedRaw.length / strippedFull.length) >= 0.55;
  }

  function extractStructuredPrice(rootEl, env, styleCache) {
    const text = extractStructuredPriceText(rootEl, { maxLen: 96, styleCache });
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

  const SPLIT_RUN_BREAK_TAGS = new Set([
    'DIV', 'P', 'UL', 'OL', 'LI', 'TABLE', 'TBODY', 'THEAD', 'TFOOT', 'TR', 'TD', 'TH',
    'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'MAIN', 'FORM', 'BR', 'HR',
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG'
  ]);

  function joinSplitRunTokens(tokens) {
    let out = '';
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const hasSpace = i > 0 && tok.spaceBefore;
      const useFraction = Boolean(
        tok.isExplicitFraction ||
        (tok.isPlainSpanTwoDigit && (!hasSpace || /[.,]\s*$/.test(out)))
      );
      if (useFraction) {
        out = appendFractionOrText(out, tok.text, true, false);
      } else {
        out = appendFractionOrText(out, tok.text, false, hasSpace);
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  /**
   * 识别相邻行内拆分价格子节点序列（如 <span>$</span><span>19</span><sup>99</sup> 或含其他已标微标同级时的主价格）。
   * 仅匹配每个单节点均无法独立命中价格、拼接 2~4 个相邻节点后唯一命中合法价格的区段。
   */
  function findSplitChildPriceRuns(parentEl, env, styleCache) {
    if (!parentEl || parentEl.nodeType !== 1 || !parentEl.childNodes) return [];
    const childNodes = parentEl.childNodes;
    if (childNodes.length < 2 || childNodes.length > 24) return [];

    const segments = [];
    let currentSeg = [];
    let pendingSpace = false;

    const flushSeg = () => {
      if (currentSeg.length >= 2) {
        segments.push(currentSeg);
      }
      currentSeg = [];
      pendingSpace = false;
    };

    for (let i = 0; i < childNodes.length; i++) {
      const ch = childNodes[i];
      if (!ch) continue;
      if (ch.nodeType === 3) {
        const raw = ch.nodeValue || '';
        const trimmed = raw.trim();
        if (!trimmed) {
          if (raw.length > 0 && currentSeg.length > 0) pendingSpace = true;
          continue;
        }
        const standalone = findPriceMatches(trimmed, trimmed, env).length > 0;
        if (standalone) {
          flushSeg();
          continue;
        }
        currentSeg.push({
          node: ch,
          text: trimmed,
          spaceBefore: pendingSpace || /^\s/.test(raw),
          isExplicitFraction: false,
          isPlainSpanTwoDigit: false
        });
        pendingSpace = /\s$/.test(raw);
      } else if (ch.nodeType === 1) {
        const tag = (ch.tagName || '').toUpperCase();
        if (isFxUiNode(ch)) {
          flushSeg();
          continue;
        }
        if (SPLIT_RUN_BREAK_TAGS.has(tag)) {
          flushSeg();
          continue;
        }
        if (
          (ch.dataset && ch.dataset.fxRaw) ||
          (ch.querySelector && ch.querySelector('.fx-badge, [data-fx-raw]'))
        ) {
          flushSeg();
          continue;
        }
        if (
          isVisuallyHiddenElement(ch, styleCache) ||
          isA11yScreenReaderTwin(ch, styleCache) ||
          isStruckElement(ch, styleCache)
        ) {
          flushSeg();
          continue;
        }
        const rawText = extractStructuredPriceText(ch, { maxLen: 48, styleCache });
        const trimmed = rawText.trim();
        if (!trimmed) {
          flushSeg();
          continue;
        }
        if (findPriceMatches(trimmed, trimmed, env).length > 0) {
          flushSeg();
          continue;
        }
        const cls = getClassString(ch);
        const isTwoDigit = /^\d{2}$/.test(trimmed);
        const isExplicitFraction = isTwoDigit && (tag === 'SUP' || FRACTION_CLASS_RE.test(cls));
        const isPlainSpanTwoDigit = isTwoDigit && !isExplicitFraction && tag === 'SPAN';
        currentSeg.push({
          node: ch,
          text: trimmed,
          spaceBefore: pendingSpace,
          isExplicitFraction,
          isPlainSpanTwoDigit
        });
        pendingSpace = false;
      } else {
        flushSeg();
      }
    }
    flushSeg();

    const results = [];
    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      let start = 0;
      while (start < seg.length - 1) {
        let best = null;
        const maxLenToks = Math.min(4, seg.length - start);
        for (let len = 2; len <= maxLenToks; len++) {
          const slice = seg.slice(start, start + len);
          const runText = joinSplitRunTokens(slice);
          if (!runText || runText.length > 36) continue;
          const matches = findPriceMatches(runText, runText, env);
          if (matches.length !== 1) continue;
          const info = matches[0];
          if (!isPriceContainerTextValid(runText, info.raw)) continue;

          // 若扩展末位 token 后 matched raw 与 value 完全未变化，保留更短的紧凑匹配区间，避免把长说明文字并入微标锚点
          if (best && info.raw === best.info.raw && info.value === best.info.value) {
            continue;
          }
          best = {
            nodes: slice.map((t) => t.node),
            lastNode: slice[slice.length - 1].node,
            text: runText,
            info,
            endIdx: start + len
          };
        }
        if (best) {
          results.push({
            nodes: best.nodes,
            lastNode: best.lastNode,
            text: best.text,
            info: best.info
          });
          start = best.endIdx;
        } else {
          start++;
        }
      }
    }

    return results;
  }

  const api = {
    normalizeFullWidth,
    parseLocalizedNumber,
    isJapaneseHost,
    isChineseHost,
    extractPageCurrencyHint,
    extractCleanText,
    samplePageHasJapaneseKana,
    samplePageYenProfile,
    detectYenOrYuan,
    findPriceMatches,
    parseSinglePrice,
    parsePureNumber,
    getCachedComputedStyle,
    isVisuallyHiddenElement,
    isA11yScreenReaderTwin,
    isStruckElement,
    extractStructuredPriceText,
    isPriceContainerTextValid,
    extractStructuredPrice,
    findSplitChildPriceRuns
  };

  root.FXParser = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
