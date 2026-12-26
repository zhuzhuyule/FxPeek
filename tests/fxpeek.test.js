'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FXC = require(path.join(ROOT, 'shared', 'currencies.js'));
const FXS = require(path.join(ROOT, 'shared', 'storage.js'));
const FXP = require(path.join(ROOT, 'shared', 'parser.js'));

function makeTextNode(val) {
  return {
    nodeType: 3,
    nodeValue: val,
    textContent: val
  };
}

function makeEl(tagName, children, attrs) {
  const a = attrs || {};
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    className: a.className || '',
    dataset: Object.assign({}, a.dataset || {}),
    style: a.style || {},
    hidden: Boolean(a.hidden),
    childNodes: children || [],
    children: (children || []).filter((c) => c && c.nodeType === 1),
    getAttribute(name) {
      if (name === 'class') return el.className;
      return Object.prototype.hasOwnProperty.call(a, name) ? a[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(a, name);
    },
    querySelector() {
      return a._nestedMatch || null;
    }
  };
  Object.defineProperty(el, 'textContent', {
    get() {
      return el.childNodes.map((c) => c.textContent || c.nodeValue || '').join('');
    }
  });
  return el;
}

test('P0: version consistency and unchanged least-privilege manifest permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(ROOT, 'popup.js'), 'utf8');
  const readmeZh = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const readmeEn = fs.readFileSync(path.join(ROOT, 'README.en.md'), 'utf8');

  assert.equal(manifest.version, '1.8.0');
  assert.deepEqual(manifest.permissions, ['storage', 'alarms']);
  assert.deepEqual(manifest.host_permissions, [
    'https://open.er-api.com/*',
    'https://api.frankfurter.dev/*'
  ]);

  assert.match(popupHtml, /id="appVersionTag"[^>]*>v1\.8\.0</);
  assert.match(popupJs, /return '1\.8\.0';/);
  assert.match(readmeZh, /FxPeek-v1\.8\.0\.zip/);
  assert.match(readmeEn, /FxPeek-v1\.8\.0\.zip/);
  assert.match(readmeZh, /chromewebstore\.google\.com\/detail\/fxpeek/);
  assert.match(readmeEn, /chromewebstore\.google\.com\/detail\/fxpeek/);
});

test('P0: Swiss apostrophe comma-decimal and custom amount currencyHint fix', () => {
  assert.equal(FXP.parseLocalizedNumber("1'299,50", 'CHF'), 1299.5);
  assert.equal(FXP.parseLocalizedNumber("1\u2019299,50", 'CHF'), 1299.5);
  assert.equal(FXP.parseLocalizedNumber("1'299.50", 'CHF'), 1299.5);

  const eurRes = FXS.validateAndAddCustomAmount([], '1.299', 'EUR');
  assert.equal(eurRes.ok, true);
  assert.equal(eurRes.value, 1299);

  const vndRes = FXS.validateAndAddCustomAmount([], '50.000', 'VND');
  assert.equal(vndRes.ok, true);
  assert.equal(vndRes.value, 50000);
});

test('Price parser: compound ISO+symbol, regional formats, dashes, micro-decimals, magnitude suffixes', () => {
  const cases = [
    ['HKD$120', 'HKD', 120],
    ['HKD $120', 'HKD', 120],
    ['$120 HKD', 'HKD', 120],
    ['CAD$29.00', 'CAD', 29],
    ['CAD $29.00', 'CAD', 29],
    ['$120 CAD', 'CAD', 120],
    ['AUD $49', 'AUD', 49],
    ['TWD $300', 'TWD', 300],
    ['$300 TWD', 'TWD', 300],
    ['$9.990 CLP', 'CLP', 9990],
    ['CLP $9.990', 'CLP', 9990],
    ['BRL R$ 49,90', 'BRL', 49.9],
    ['JPY ¥1,200', 'JPY', 1200],
    ['CNY ¥1,200', 'CNY', 1200],
    ['199 kr NOK', 'NOK', 199],
    ['15,000원', 'KRW', 15000],
    ['15,000 원', 'KRW', 15000],
    ['€ 19,-', 'EUR', 19],
    ['1.299,- €', 'EUR', 1299],
    ['CHF 49.-', 'CHF', 49],
    ['CHF 29.–', 'CHF', 29],
    ['SEK 199:-', 'SEK', 199],
    ['$0.0015', 'USD', 0.0015],
    ['$0.00025/1K tokens', 'USD', 0.00025],
    ['$120K/yr', 'USD', 120000],
    ['$1.5M', 'USD', 1500000],
    ['$2.4B', 'USD', 2400000000],
    ['1,280万円', 'JPY', 12800000],
    ['¥5亿', 'CNY', 500000000]
  ];

  for (const [text, expectedCode, expectedVal] of cases) {
    const matches = FXP.findPriceMatches(text, text, { host: 'example.com', docLang: 'en' });
    assert.equal(matches.length, 1, `Expected 1 match for "${text}", got ${JSON.stringify(matches)}`);
    assert.equal(matches[0].code, expectedCode, `Wrong code for "${text}"`);
    assert.ok(Math.abs(matches[0].value - expectedVal) < 1e-9, `Wrong value for "${text}": ${matches[0].value}`);
  }

  const zhYen = FXP.findPriceMatches('¥500万', '¥500万', { docLang: 'zh-CN' });
  assert.equal(zhYen.length, 1);
  assert.equal(zhYen[0].code, 'CNY');
  assert.equal(zhYen[0].value, 5000000);
});

test('Price parser: anti-false-positive guards remain strict', () => {
  assert.deepEqual(FXP.findPriceMatches('PHP 8.3', 'PHP 8.3', {}), []);
  assert.deepEqual(FXP.findPriceMatches('Try 14 days', 'Try 14 days', {}), []);
  assert.deepEqual(FXP.findPriceMatches('TRY 14 DAYS', 'TRY 14 DAYS', {}), []);
  assert.equal(FXP.parseLocalizedNumber('12 34', 'EUR'), null);
  assert.equal(FXP.parseLocalizedNumber('0,125', 'EUR'), 0.125);

  const mismatchedIso = FXP.findPriceMatches('EUR $19.99', 'EUR $19.99', {});
  assert.equal(mismatchedIso.length, 1);
  assert.equal(mismatchedIso[0].code, 'USD');
  assert.equal(mismatchedIso[0].raw, '$19.99');
});

test('Currencies: adaptiveMicro precision preserves default behavior when opted out', () => {
  assert.equal(FXC.fmtAmount(0.00039, 'USD'), '0.00');
  assert.equal(FXC.fmtAmount(0.00039, { code: 'USD', adaptiveMicro: true }), '0.00039');
  assert.equal(FXC.fmtAmount(0.0036, { code: 'CNY', adaptiveMicro: true }), '0.0036');
  assert.equal(FXC.fmtAmount(0.4, { code: 'JPY', adaptiveMicro: true }), '0.4');
  assert.equal(FXC.fmtAmount(0, { code: 'USD', adaptiveMicro: true }), '0.00');
  assert.equal(FXC.fmtAmount(12.5, { code: 'USD', adaptiveMicro: true }), '12.50');
  assert.equal(typeof FXC.isFlagEmojiSupported, 'function');
});

test('Storage: standalone require works for arithmetic evaluator & sanitizeMainAmountInput', () => {
  assert.equal(FXS.evaluateAmountExpression('4.99 * 12', 'USD').value, 59.88);
  assert.equal(FXS.evaluateAmountExpression('29.9 + 6.5', 'USD').value, 36.4);
  assert.equal(FXS.evaluateAmountExpression('(19.99 + 5) * 2', 'USD').value, 49.98);
  assert.equal(FXS.evaluateAmountExpression('4,99 * 12', 'EUR').value, 59.88);
  assert.equal(FXS.evaluateAmountExpression("1'299.50 + 0.5", 'CHF').value, 1300);

  const partial = FXS.sanitizeMainAmountInput('4.99 * ', 'USD');
  assert.equal(partial.isExpression, true);
  assert.equal(partial.isCompleteExpression, false);
  assert.equal(partial.value, 4.99);

  assert.equal(FXS.sanitizeMainAmountInput('100 / 0', 'USD').value, null);
  assert.equal(FXS.sanitizeMainAmountInput('10 - 20', 'USD').value, null);

  const clamped = FXS.sanitizeMainAmountInput('99999999999 * 2', 'USD');
  assert.equal(clamped.clamped, true);
  assert.equal(clamped.value, FXS.MAX_AMOUNT);

  const plainChf = FXS.sanitizeMainAmountInput("1'299.50", 'CHF');
  assert.equal(plainChf.isExpression, false);
  assert.equal(plainChf.value, 1299.5);
});

test('Storage: disabledHosts helpers and quota guard invariants', () => {
  assert.equal(FXS.normalizeHostname('https://Example.COM:8080/pricing?plan=pro'), 'example.com');
  assert.equal(FXS.normalizeHostname('localhost:3000'), 'localhost');
  assert.equal(FXS.normalizeHostname('not a host'), '');

  const clean = FXS.sanitizeDisabledHosts(['Example.COM', 'example.com', 'github.com', 'bad host']);
  assert.deepEqual(clean, ['example.com', 'github.com']);
  assert.equal(FXS.isHostDisabled('github.com', clean), true);
  assert.equal(FXS.isHostDisabled('stripe.com', clean), false);

  const added = FXS.toggleDisabledHost(clean, 'stripe.com');
  assert.equal(added.disabled, true);
  assert.deepEqual(added.list, ['example.com', 'github.com', 'stripe.com']);

  const removed = FXS.toggleDisabledHost(added.list, 'github.com');
  assert.equal(removed.disabled, false);
  assert.deepEqual(removed.list, ['example.com', 'stripe.com']);

  assert.equal(FXS.KEYS.DISABLED_HOSTS, 'fx-disabled-hosts');
  assert.equal(FXS.KEYS.ONBOARDING_DISMISSED, 'fx-onboarding-dismissed');
});

test('DOM helpers: SaaS billing affixes and findSplitChildPriceRuns', () => {
  assert.equal(FXP.isPriceContainerTextValid('$49 per user / month, billed annually', '$49'), true);
  assert.equal(FXP.isPriceContainerTextValid('€19.99 excl. VAT', '€19.99'), true);

  const sym = makeEl('span', [makeTextNode('$')]);
  const whole = makeEl('span', [makeTextNode('19')]);
  const frac = makeEl('sup', [makeTextNode('99')]);
  const perMo = makeEl('span', [makeTextNode(' / mo')]);
  const parent = makeEl('div', [sym, whole, frac, perMo]);

  const runs = FXP.findSplitChildPriceRuns(parent, { host: 'example.com', docLang: 'en' });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].info.code, 'USD');
  assert.equal(runs[0].info.value, 19.99);
  assert.equal(runs[0].lastNode, frac);

  const saveBadge = makeEl('span', [makeTextNode('Save $5')], { dataset: { fxRaw: 'Save $5|USD|5' } });
  const mixedParent = makeEl('div', [saveBadge, sym, whole, frac]);
  const mixedRuns = FXP.findSplitChildPriceRuns(mixedParent, { host: 'example.com', docLang: 'en' });
  assert.equal(mixedRuns.length, 1);
  assert.equal(mixedRuns[0].info.value, 19.99);

  const compactSpanFrac = makeEl('span', [makeTextNode('99')]);
  const compactParent = makeEl('div', [sym, whole, compactSpanFrac]);
  const compactRuns = FXP.findSplitChildPriceRuns(compactParent, { host: 'example.com', docLang: 'en' });
  assert.equal(compactRuns.length, 1);
  assert.equal(compactRuns[0].info.code, 'USD');
  assert.equal(compactRuns[0].info.value, 19.99);

  const spacedParent = makeEl('div', [
    makeEl('span', [makeTextNode('1')]),
    makeTextNode(' '),
    makeEl('span', [makeTextNode('50')]),
    makeTextNode(' '),
    makeEl('span', [makeTextNode('EUR')])
  ]);
  const spacedRuns = FXP.findSplitChildPriceRuns(spacedParent, { host: 'example.com', docLang: 'en' });
  assert.equal(spacedRuns.length, 1);
  assert.equal(spacedRuns[0].info.code, 'EUR');
  assert.equal(spacedRuns[0].info.value, 50);
  const spacedExtracted = FXP.extractStructuredPrice(spacedParent, { host: 'example.com', docLang: 'en' });
  assert.equal(spacedExtracted && spacedExtracted.info.code, 'EUR');
  assert.equal(spacedExtracted && spacedExtracted.info.value, 50);
});
