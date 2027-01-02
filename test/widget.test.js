import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import widget, {
  PLANS,
  FAVICON_SRC,
  API_URL,
  STORE_KEY,
  normalizeFamily,
  parseLabelAmount,
  detectExplicitTier,
  parseTierOverride,
  inferTierCandidates,
  buildSnapshot,
  parseQuotaPayload,
  renderSnapshot,
  renderError,
  renderNotice,
  formatMoney,
  formatPercent,
  keyFingerprint,
  isReusableSnapshot,
} from '../routerplus-pass.js';

const NOW = Date.parse('2027-01-02T06:00:00.000Z');
const CYCLE = '2027-02-01T00:00:00.000Z';
const FIRST_DAY_RESET = '2027-01-02T10:00:00.000Z';
const API_KEY = 'tm_vk_unit_test_secret_do_not_store';

class MemoryStorage {
  constructor(initial = {}) {
    this.data = structuredClone(initial);
    this.writes = [];
  }
  getJSON(key) {
    return this.data[key] == null ? null : structuredClone(this.data[key]);
  }
  setJSON(key, value) {
    this.data[key] = structuredClone(value);
    this.writes.push(structuredClone(value));
  }
}

function rawQuota(overrides = {}) {
  const {
    label = 'Pass, $194 left',
    usedPercent = 25.5,
    resetsAt = CYCLE,
    firstDay = {
      id: 'pass-first-day',
      label: 'First day, $5 left',
      usedPercent: 75,
      resetsAt: FIRST_DAY_RESET,
    },
    accountLabel = 'tm_vk_***test',
  } = overrides;
  const windows = [
    {
      id: 'pass',
      label,
      usedPercent,
      resetsAt,
      windowSeconds: 2592000,
      windowMinutes: 43200,
    },
  ];
  if (firstDay) windows.push(firstDay);
  return {
    object: 'usage',
    accounts: [{ label: accountLabel, windows }],
  };
}

function normalizedQuota(overrides = {}) {
  return parseQuotaPayload(rawQuota(overrides));
}

function snapshotFor(overrides = {}, options = {}) {
  return buildSnapshot(normalizedQuota(overrides), {
    now: options.now ?? NOW,
    tierOverride: options.tierOverride ?? null,
    cachedProfile: options.cachedProfile ?? null,
  });
}

function jsonResponse(body, status = 200) {
  return {
    status,
    body,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

function makeCtx({
  family = 'systemMedium',
  env = { ROUTERPLUS_API_KEY: API_KEY },
  now = NOW,
  response,
  networkError = false,
  storage = new MemoryStorage(),
} = {}) {
  const calls = [];
  const ctx = {
    widgetFamily: family,
    env,
    now,
    storage,
    http: {
      async get(url, options) {
        calls.push({ url, options });
        if (networkError) throw new Error('socket hang up');
        return response;
      },
    },
  };
  return { ctx, calls, storage };
}

function collectText(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'text') out.push(node.text);
  if (Array.isArray(node.children)) {
    for (const child of node.children) collectText(child, out);
  }
  return out;
}

function allNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  out.push(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) allNodes(child, out);
  }
  return out;
}

function textIncludes(widgetNode, needle) {
  return collectText(widgetNode).some((text) => text.includes(needle));
}

// 按 Egern Widget DSL 文档校验结构，避免把 SwiftUI/JSON 常见写法误当成 Egern 支持的字段。
const VALID_NODE_TYPES = new Set(['widget', 'stack', 'text', 'image', 'spacer', 'date']);
const VALID_WEIGHTS = new Set([
  'ultraLight',
  'thin',
  'light',
  'regular',
  'medium',
  'semibold',
  'bold',
  'heavy',
  'black',
]);
const VALID_ALIGN = new Set(['start', 'end', 'center']);
const COLOR_RE = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function assertColor(value, path) {
  if (typeof value === 'string') {
    assert.match(value, COLOR_RE, `${path}: invalid color ${value}`);
    return;
  }
  assert.ok(value && typeof value === 'object', `${path}: invalid color`);
  assertColor(value.light, `${path}.light`);
  assertColor(value.dark, `${path}.dark`);
}

function assertPadding(value, path) {
  if (typeof value === 'number') {
    assert.ok(value >= 0, `${path}: padding must be non-negative`);
    return;
  }
  assert.ok(Array.isArray(value) && (value.length === 2 || value.length === 4), `${path}: invalid padding`);
  for (const item of value) assert.ok(Number.isFinite(item) && item >= 0, `${path}: invalid padding item`);
}

function validateWidget(root) {
  const check = (node, path, isRoot = false) => {
    assert.ok(node && typeof node === 'object' && !Array.isArray(node), `${path}: not an object`);
    assert.ok(VALID_NODE_TYPES.has(node.type), `${path}: unsupported type ${node.type}`);
    if (!isRoot) assert.notEqual(node.type, 'widget', `${path}: nested widget is not allowed`);

    for (const [key, value] of Object.entries(node)) {
      assert.notEqual(value, undefined, `${path}.${key}: undefined value`);
    }

    if (node.refreshAfter !== undefined) {
      assert.equal(typeof node.refreshAfter, 'string', `${path}.refreshAfter must be ISO string`);
      assert.ok(Number.isFinite(Date.parse(node.refreshAfter)), `${path}.refreshAfter parse`);
    }
    if (node.url !== undefined) {
      assert.equal(node.type, 'widget', `${path}.url only on widget`);
      assert.match(node.url, /^https?:\/\//);
    }
    if (node.textColor !== undefined) assertColor(node.textColor, `${path}.textColor`);
    if (node.color !== undefined) assertColor(node.color, `${path}.color`);
    if (node.backgroundColor !== undefined) assertColor(node.backgroundColor, `${path}.backgroundColor`);
    if (node.borderColor !== undefined) assertColor(node.borderColor, `${path}.borderColor`);
    if (node.borderWidth !== undefined) assert.ok(Number.isFinite(node.borderWidth) && node.borderWidth >= 0, `${path}.borderWidth`);

    if (node.backgroundGradient !== undefined) {
      const gradient = node.backgroundGradient;
      assert.equal(gradient.type, 'linear', `${path}: expected linear gradient`);
      assert.ok(Array.isArray(gradient.colors) && gradient.colors.length >= 2, `${path}: gradient colors`);
      assert.ok(Array.isArray(gradient.stops), `${path}: gradient stops`);
      assert.equal(gradient.stops.length, gradient.colors.length, `${path}: stops/colors mismatch`);
      for (const color of gradient.colors) assertColor(color, `${path}.gradient.color`);
      for (const stop of gradient.stops) assert.ok(stop >= 0 && stop <= 1, `${path}: stop range`);
      for (const key of ['startPoint', 'endPoint']) {
        assert.ok(gradient[key] && Number.isFinite(gradient[key].x) && Number.isFinite(gradient[key].y));
      }
    }

    if (node.padding !== undefined) assertPadding(node.padding, `${path}.padding`);
    if (node.gap !== undefined) assert.ok(Number.isFinite(node.gap) && node.gap >= 0, `${path}.gap`);
    if (node.flex !== undefined) assert.ok(Number.isFinite(node.flex) && node.flex > 0, `${path}.flex`);
    if (node.minScale !== undefined) assert.ok(node.minScale > 0 && node.minScale <= 1, `${path}.minScale`);
    if (node.maxLines !== undefined) assert.ok(Number.isInteger(node.maxLines) && node.maxLines > 0, `${path}.maxLines`);

    if (node.type === 'stack') {
      assert.ok(Array.isArray(node.children), `${path}.children must be array`);
      if (node.direction !== undefined) assert.ok(['row', 'column'].includes(node.direction), `${path}.direction`);
      if (node.alignItems !== undefined) assert.ok(VALID_ALIGN.has(node.alignItems), `${path}.alignItems`);
    }
    if (node.type === 'text') {
      assert.equal(typeof node.text, 'string', `${path}.text`);
      assert.ok(node.font && typeof node.font === 'object', `${path}.font`);
      assert.ok(Number.isFinite(node.font.size) && node.font.size > 0, `${path}.font.size`);
      if (node.font.weight !== undefined) assert.ok(VALID_WEIGHTS.has(node.font.weight), `${path}.font.weight`);
      if (node.textAlign !== undefined) assert.ok(['left', 'center', 'right'].includes(node.textAlign), `${path}.textAlign`);
    }
    if (node.type === 'image') {
      assert.equal(typeof node.src, 'string', `${path}.src`);
      assert.ok(
        /^sf-symbol:[A-Za-z0-9.]+$/.test(node.src) || /^data:image\/[a-z0-9.+-]+(?:;base64)?,/i.test(node.src),
        `${path}.src`,
      );
      assert.ok(Number.isFinite(node.width) && node.width > 0, `${path}.width`);
      assert.ok(Number.isFinite(node.height) && node.height > 0, `${path}.height`);
      if (node.resizeMode !== undefined) assert.ok(['contain', 'cover'].includes(node.resizeMode), `${path}.resizeMode`);
      if (node.borderRadius !== undefined) assert.ok(Number.isFinite(node.borderRadius) && node.borderRadius >= 0, `${path}.borderRadius`);
    }
    if (node.type === 'spacer' && node.length !== undefined) {
      assert.ok(Number.isFinite(node.length) && node.length >= 0, `${path}.length`);
    }

    if (Array.isArray(node.children)) {
      node.children.forEach((child, index) => check(child, `${path}.children[${index}]`));
    }
  };

  assert.equal(root.type, 'widget');
  check(root, 'widget', true);
  const serialized = JSON.stringify(root);
  assert.ok(serialized.length > 0);
  assert.deepEqual(JSON.parse(serialized), root);
  assertEgernSafeLayout(root);
}

// 真机验证：Egern 在 row 内放带 flex 的 column 时，会把 column 内文字
// 当作居中块排版，导致品牌标题、主金额和指标卡整体错位。关键内容一律
// 用 root 级别的扁平 row + spacer 排版；这里把它固化成结构回归测试。
function assertEgernSafeLayout(root) {
  const visit = (node, parent, path) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.children)) {
      node.children.forEach((child, index) => {
        if (
          child &&
          child.type === 'stack' &&
          child.direction === 'column' &&
          parent &&
          parent.type === 'stack' &&
          parent.direction === 'row'
        ) {
          assert.fail(`${path}.children[${index}]: column inside row is not allowed in Egern layout`);
        }
        if (child && child.type === 'stack' && child.direction === 'column') {
          assert.equal(child.flex, undefined, `${path}.children[${index}]: flex column shifts content`);
        }
        visit(child, node, `${path}.children[${index}]`);
      });
    }
  };
  visit(root, null, 'widget');
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. label 与档位推断
// ─────────────────────────────────────────────────────────────────────────────

test('parses dollar amounts from RouterPlus windows labels', () => {
  assert.deepEqual(parseLabelAmount('Pass, $93 left'), { value: 93, decimals: 0 });
  assert.deepEqual(parseLabelAmount('Pass, $93.00 left'), { value: 93, decimals: 2 });
  assert.deepEqual(parseLabelAmount('Pass, $5.80 left'), { value: 5.8, decimals: 2 });
  assert.deepEqual(parseLabelAmount('Pass, $1,234.50 left'), { value: 1234.5, decimals: 2 });
  assert.deepEqual(parseLabelAmount('Pass · US$ 5.80 left'), { value: 5.8, decimals: 2 });
  assert.deepEqual(parseLabelAmount('Pass · USD 5.8'), { value: 5.8, decimals: 1 });
  assert.deepEqual(parseLabelAmount('Pass, $0 left'), { value: 0, decimals: 0 });
  assert.equal(parseLabelAmount('Pass, no amount'), null);
  assert.equal(parseLabelAmount(null), null);
});

test('infers Pass / Pass Plus / Pass Max from amount and usedPercent', () => {
  const passAtStart = inferTierCandidates({ remainingUsd: 125, decimals: 0, usedPercent: 0 });
  assert.deepEqual(passAtStart.candidates, ['pass']);

  const passAt25 = inferTierCandidates({ remainingUsd: 93.13, decimals: 2, usedPercent: 25.5 });
  assert.deepEqual(passAt25.candidates, ['pass']);

  const plusAt25 = inferTierCandidates({ remainingUsd: 194, decimals: 0, usedPercent: 25.5 });
  assert.deepEqual(plusAt25.candidates, ['plus']);

  // 同样剩余 $93 但已用 25.5%：只有 Pass 的总额能解释。
  assert.deepEqual(
    inferTierCandidates({ remainingUsd: 93, decimals: 0, usedPercent: 25.5 }).candidates,
    ['pass'],
  );

  const plusAtStart = inferTierCandidates({ remainingUsd: 260, decimals: 0, usedPercent: 0 });
  assert.deepEqual(plusAtStart.candidates, ['plus']);

  const maxAt10 = inferTierCandidates({ remainingUsd: 1350, decimals: 0, usedPercent: 10 });
  assert.deepEqual(maxAt10.candidates, ['max']);

  const carriedPlus = inferTierCandidates({ remainingUsd: 340, decimals: 0, usedPercent: 8 });
  assert.deepEqual(carriedPlus.candidates, ['plus']);
  assert.ok(carriedPlus.tMin > 260 + 1.5);

  const passNearEmpty = inferTierCandidates({ remainingUsd: 3.75, decimals: 2, usedPercent: 97 });
  assert.deepEqual(passNearEmpty.candidates, ['pass']);

  const plusNearEmpty = inferTierCandidates({ remainingUsd: 13, decimals: 0, usedPercent: 95 });
  assert.deepEqual(plusNearEmpty.candidates, ['plus']);
});

test('handles the $0 rounding edge case without early exhaustion', () => {
  const p = 99.9;
  const { candidates } = inferTierCandidates({ remainingUsd: 0, decimals: 0, usedPercent: p });
  assert.deepEqual(candidates, ['pass', 'plus']);

  const snapshot = snapshotFor({ label: 'Pass, $0 left', usedPercent: p });
  assert.equal(snapshot.tier, null);
  assert.equal(snapshot.status, 'active');
  assert.equal(snapshot.remainingUsd, null);
  assert.equal(snapshot.remainingUpperBound, 0.5);
  const widgetNode = renderSnapshot('systemSmall', snapshot, {
    now: NOW,
    refreshAfter: new Date(NOW + 900000).toISOString(),
  });
  assert.ok(textIncludes(widgetNode, '<$0.50'), collectText(widgetNode).join(' | '));
  assert.ok(!textIncludes(widgetNode, '额度已用尽'));
});

test('only exhausts when usedPercent reaches 100', () => {
  const cachedPass = {
    tier: 'pass',
    entitlementUsd: 125,
    cycleResetMs: Date.parse(CYCLE),
    updatedAt: NOW - 1000,
  };
  const full = snapshotFor(
    { label: 'Pass, $0 left', usedPercent: 100, firstDay: null },
    { cachedProfile: cachedPass },
  );
  assert.equal(full.tier, 'pass');
  assert.equal(full.status, 'exhausted');
  assert.equal(full.remainingUsd, 0);
  const widgetNode = renderSnapshot('systemSmall', full, {
    now: NOW,
    refreshAfter: new Date(NOW + 900000).toISOString(),
  });
  assert.ok(textIncludes(widgetNode, '额度已用尽'));
  assert.ok(textIncludes(widgetNode, '$0.00'));

  const almost = snapshotFor(
    { label: 'Pass, $0.01 left', usedPercent: 99.99, firstDay: null },
    { cachedProfile: cachedPass },
  );
  assert.equal(almost.status, 'active');
  assert.equal(almost.tier, 'pass');
});

test('detects explicit tier names, overrides and management keys', () => {
  assert.equal(detectExplicitTier('RouterPlus Pass Max, $900 left'), 'max');
  assert.equal(detectExplicitTier('Pass Plus, $200 left'), 'plus');
  assert.equal(detectExplicitTier('Pass, $93 left'), null);
  assert.equal(parseTierOverride('auto'), null);
  assert.equal(parseTierOverride(''), null);
  assert.equal(parseTierOverride('pass'), 'pass');
  assert.equal(parseTierOverride('Pass Plus'), 'plus');
  assert.equal(parseTierOverride('MAX'), 'max');
  assert.equal(parseTierOverride('RouterPlus Pass Max'), 'max');
  assert.equal(parseTierOverride('garbage'), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. 快照构建
// ─────────────────────────────────────────────────────────────────────────────

test('builds a Pass Plus snapshot with DeepSeek balance', () => {
  const snapshot = snapshotFor();
  assert.equal(snapshot.tier, 'plus');
  assert.equal(snapshot.tierSource, 'inferred');
  assert.equal(snapshot.entitlementUsd, 260);
  assert.equal(snapshot.isCarryover, false);
  assert.equal(snapshot.remainingUsd, 194);
  assert.equal(snapshot.usedPercent, 25.5);
  assert.equal(snapshot.status, 'active');
  assert.equal(snapshot.fetchedAt, NOW);
  assert.equal(snapshot.resetsAt, CYCLE);
  assert.equal(snapshot.cycleResetMs, Date.parse(CYCLE));
  assert.equal(snapshot.firstDay.remainingUsd, 5);
  assert.equal(snapshot.firstDay.usedPercent, 75);
  assert.equal(snapshot.firstDay.resetAtMs, Date.parse(FIRST_DAY_RESET));
  assert.equal(snapshot.firstDay.exhausted, false);
  assert.equal(snapshot.accountLabel, 'tm_vk_***test');
});

test('builds Pass and Pass Max snapshots', () => {
  const pass = snapshotFor({
    label: 'Pass, $93.00 left',
    usedPercent: 25.5,
    firstDay: null,
  });
  assert.equal(pass.tier, 'pass');
  assert.equal(pass.entitlementUsd, 125);
  assert.equal(pass.remainingUsd, 93);
  assert.equal(pass.isCarryover, false);

  const max = snapshotFor({
    label: 'Pass, $1,314.90 left',
    usedPercent: 12.34,
    firstDay: null,
  });
  assert.equal(max.tier, 'max');
  assert.equal(max.tierSource, 'inferred');
  assert.equal(max.entitlementUsd, 1500);
  assert.equal(max.isCarryover, false);
  assert.equal(max.remainingUsd, 1314.9);
});

test('carries over unused allowance from an upgraded plan', () => {
  const plus = snapshotFor({ label: 'Pass, $340 left', usedPercent: 8, firstDay: null });
  assert.equal(plus.tier, 'plus');
  assert.equal(plus.isCarryover, true);
  assert.ok(plus.entitlementUsd > 260);
  assert.ok(plus.entitlementUsd >= 369 && plus.entitlementUsd <= 371);
  assert.equal(plus.remainingUsd, 340);

  const max = snapshotFor({ label: 'Pass, $1,734 left', usedPercent: 8, firstDay: null });
  assert.equal(max.tier, 'max');
  // 已用 8% 却有 $1,734 剩余，只有 Max 含结转的总额（约 $1,884.78）说得通。
  assert.equal(max.isCarryover, true);
  assert.ok(max.entitlementUsd > 1884 && max.entitlementUsd < 1885);
  assert.equal(max.remainingUsd, 1734);

  const carriedMax = snapshotFor({ label: 'Pass, $1,735 left', usedPercent: 8, firstDay: null });
  assert.equal(carriedMax.tier, 'max');
  assert.equal(carriedMax.tierSource, 'estimate');
  assert.equal(carriedMax.isCarryover, true);
  assert.ok(carriedMax.entitlementUsd > 1885 && carriedMax.entitlementUsd < 1887);
});

test('uses tier override when supplied', () => {
  const overridden = snapshotFor({ label: 'Pass, $93 left', usedPercent: 25.5 }, { tierOverride: 'plus' });
  assert.equal(overridden.tier, 'plus');
  assert.equal(overridden.tierSource, 'override');
  assert.equal(overridden.entitlementUsd, 260);

  const forcedMax = snapshotFor({ label: 'Pass, $93 left', usedPercent: 25.5 }, { tierOverride: 'max' });
  assert.equal(forcedMax.tier, 'max');
  assert.equal(forcedMax.tierSource, 'override');
  assert.equal(forcedMax.entitlementUsd, 1500);
  assert.equal(forcedMax.isCarryover, false);
});

test('keeps an unambiguous tier cached during ambiguous readings in the same cycle', () => {
  const earlier = snapshotFor();
  const cachedProfile = {
    tier: earlier.tier,
    entitlementUsd: earlier.entitlementUsd,
    cycleResetMs: earlier.cycleResetMs,
    updatedAt: earlier.fetchedAt,
  };
  const ambiguous = snapshotFor(
    { label: 'Pass, $0 left', usedPercent: 99.9, firstDay: null },
    { cachedProfile },
  );
  assert.equal(ambiguous.tier, 'plus');
  assert.equal(ambiguous.tierSource, 'cache');
  assert.equal(ambiguous.entitlementUsd, 260);
  assert.equal(ambiguous.status, 'active');
  assert.ok(ambiguous.remainingUsd > 0 && ambiguous.remainingUsd < 0.5);

  const exhausted = snapshotFor(
    { label: 'Pass, $0 left', usedPercent: 100, firstDay: null },
    { cachedProfile },
  );
  assert.equal(exhausted.tier, 'plus');
  assert.equal(exhausted.tierSource, 'cache');
  assert.equal(exhausted.status, 'exhausted');
  assert.equal(exhausted.remainingUsd, 0);

  // 缓存属于上一个周期：重置日期变了就不再沿用，99.9% 的模糊读数只能待识别。
  const nextCycle = snapshotFor(
    {
      label: 'Pass, $0 left',
      usedPercent: 99.9,
      resetsAt: '2027-03-01T00:00:00.000Z',
      firstDay: null,
    },
    { cachedProfile },
  );
  assert.equal(nextCycle.tier, null);
  assert.equal(nextCycle.tierSource, 'unknown');
  assert.equal(nextCycle.status, 'active');
});

test('does not let a same-cycle cache override contradictory fresh evidence', () => {
  const earlier = snapshotFor();
  const cachedProfile = {
    tier: earlier.tier,
    entitlementUsd: earlier.entitlementUsd,
    cycleResetMs: earlier.cycleResetMs,
    updatedAt: earlier.fetchedAt,
  };
  // 缓存是 Plus，但当前 0% 已用、剩余 $500 既不是 Plus，也不在任何已知档位附近。
  const contradictory = snapshotFor(
    { label: 'Pass, $500 left', usedPercent: 0, firstDay: null },
    { cachedProfile },
  );
  assert.equal(contradictory.tier, null);
  assert.equal(contradictory.tierSource, 'unknown');

  // 如果当前数据明确指向 Max，则直接采用当前档位，不沿用缓存里的 Plus。
  const switched = snapshotFor(
    { label: 'Pass, $1,350 left', usedPercent: 10, firstDay: null },
    { cachedProfile },
  );
  assert.equal(switched.tier, 'max');
  assert.equal(switched.tierSource, 'inferred');
});

test('adopts a fresh base total when cached carryover is no longer visible', () => {
  const earlier = snapshotFor({
    label: 'Pass, $340 left',
    usedPercent: 8,
    firstDay: null,
  });
  assert.equal(earlier.tier, 'plus');
  assert.equal(earlier.isCarryover, true);
  assert.ok(earlier.entitlementUsd > 360);

  const cachedProfile = {
    tier: earlier.tier,
    entitlementUsd: earlier.entitlementUsd,
    cycleResetMs: earlier.cycleResetMs,
    updatedAt: earlier.fetchedAt,
  };
  // 同周期后续读数：25% 已用、$195 剩余，总额就是 $260 基础档。
  // 这可能是结转因升级付款被退回而撤销，应相信当前一致的数据并清掉旧结转。
  const corrected = snapshotFor(
    { label: 'Pass, $195 left', usedPercent: 25, firstDay: null },
    { cachedProfile },
  );
  assert.equal(corrected.tier, 'plus');
  assert.equal(corrected.tierSource, 'inferred');
  assert.equal(corrected.entitlementUsd, 260);
  assert.equal(corrected.isCarryover, false);
});

test('marks an atypical total as unidentified instead of forcing a wrong tier', () => {
  const atypical = snapshotFor({ label: 'Pass, $1,000 left', usedPercent: 10, firstDay: null });
  assert.equal(atypical.tier, null);
  assert.equal(atypical.tierSource, 'unknown');
  assert.equal(atypical.remainingUsd, 1000);
  assert.equal(atypical.entitlementUsd, null);

  // $130 只比 Pass 的 $125 多 $5；不能因为"最接近"就忽略已用比例与剩余金额的矛盾。
  const nearPass = snapshotFor({ label: 'Pass, $65 left', usedPercent: 50, firstDay: null });
  assert.equal(nearPass.tier, null);
  assert.equal(nearPass.tierSource, 'unknown');
});

test('uses best-effort tier if the total is just outside a band due to rounding', () => {
  // 真实 Pass Max $1,500，因为整数显示误差可能让估计值略低于 $1,500；
  // 只要落在一个很小的容差内，仍应回退到 Max，而不是显示待识别。
  const result = inferTierCandidates({ remainingUsd: 1349, decimals: 0, usedPercent: 10.05 });
  assert.deepEqual(result.candidates, ['max']);
  // 空档区间没有候选，且估计区间没有紧贴任何档位边界 → 待识别。
  assert.equal(snapshotFor({ label: 'Pass, $1,000 left', usedPercent: 10, firstDay: null }).tier, null);
});

test('handles renewal not paid without pretending it is simple exhaustion', () => {
  const unpaid = snapshotFor({
    label: 'Pass, renewal not paid',
    usedPercent: 7,
    firstDay: null,
  });
  assert.equal(unpaid.status, 'unpaid');
  assert.equal(unpaid.usedPercent, 100);
  assert.equal(unpaid.remainingUsd, 0);

  const explicit = snapshotFor({
    label: 'Pass Max, renewal not paid',
    usedPercent: 7,
    firstDay: null,
  });
  assert.equal(explicit.status, 'unpaid');
  assert.equal(explicit.tier, 'max');
  assert.equal(explicit.tierSource, 'label');
  assert.equal(explicit.entitlementUsd, 1500);

  const cachedProfile = {
    tier: 'plus',
    entitlementUsd: 260,
    cycleResetMs: Date.parse(CYCLE),
    updatedAt: NOW - 86400000,
  };
  const historical = snapshotFor(
    { label: 'Pass, renewal not paid', usedPercent: 7, firstDay: null },
    { cachedProfile },
  );
  assert.equal(historical.status, 'unpaid');
  assert.equal(historical.tier, 'plus');
  assert.equal(historical.tierSource, 'history');
});

test('drops first-day window once its reset time has passed', () => {
  const expired = snapshotFor(
    {},
    { now: Date.parse(FIRST_DAY_RESET) + 1000 },
  );
  assert.equal(expired.firstDay, null);
});

test('hides first-day window on a renewed subscription even when the API returns the window', () => {
  const cachedProfile = {
    tier: 'plus',
    entitlementUsd: 260,
    cycleResetMs: Date.parse(CYCLE),
    firstSeenAt: NOW - 3600000,
    renewalSeen: false,
    updatedAt: NOW - 60000,
  };
  const sameFirstCycle = snapshotFor({}, { cachedProfile });
  assert.equal(sameFirstCycle.renewalSeen, false);
  assert.ok(sameFirstCycle.firstDay);

  const renewed = snapshotFor(
    {
      label: 'Pass, $194 left',
      usedPercent: 25.5,
      resetsAt: '2027-03-01T00:00:00.000Z',
      firstDay: {
        id: 'pass-first-day',
        label: 'First day, $5 left',
        usedPercent: 75,
        resetsAt: '2027-01-02T10:00:00.000Z',
      },
    },
    { cachedProfile },
  );
  assert.equal(renewed.renewalSeen, true);
  assert.equal(renewed.firstDay, null);

  // 新周期保存下来的续费标记在后续刷新中继续生效。
  const stillRenewed = snapshotFor(
    { resetsAt: '2027-03-01T00:00:00.000Z' },
    {
      cachedProfile: {
        ...cachedProfile,
        cycleResetMs: renewed.cycleResetMs,
        renewalSeen: renewed.renewalSeen,
        updatedAt: renewed.fetchedAt,
      },
    },
  );
  assert.equal(stillRenewed.firstDay, null);
});

test('hides first-day window after its first 24 hours even without a usable reset time', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const cachedProfile = {
    tier: 'plus',
    entitlementUsd: 260,
    cycleResetMs: Date.parse(CYCLE),
    firstSeenAt: NOW,
    renewalSeen: false,
    updatedAt: NOW,
  };
  const noReset = { id: 'pass-first-day', label: 'First day, $5 left', usedPercent: 75 };
  const active = snapshotFor({ firstDay: noReset }, { now: NOW + dayMs - 1000, cachedProfile });
  assert.ok(active.firstDay);

  const expired = snapshotFor({ firstDay: noReset }, { now: NOW + dayMs + 1000, cachedProfile });
  assert.equal(expired.firstDay, null);

  // 重置时间远超过 24 小时也不当作首日窗口。
  const longWindow = snapshotFor({
    firstDay: { ...noReset, resetsAt: CYCLE },
  });
  assert.equal(longWindow.firstDay, null);
});

test('normalizes family names and formats money/percent', () => {
  assert.equal(normalizeFamily('systemSmall'), 'systemSmall');
  assert.equal(normalizeFamily('Small'), 'systemSmall');
  assert.equal(normalizeFamily('systemLarge'), 'systemLarge');
  assert.equal(normalizeFamily('systemExtraLarge'), 'systemExtraLarge');
  assert.equal(normalizeFamily('accessoryCircular'), 'accessoryCircular');
  assert.equal(normalizeFamily('something-else'), 'systemMedium');
  assert.equal(formatMoney(1234.5), '$1,234.50');
  assert.equal(formatMoney(0), '$0.00');
  assert.equal(formatPercent(25.5), '25.5%');
  assert.equal(formatPercent(30), '30%');
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Egern DSL 渲染
// ─────────────────────────────────────────────────────────────────────────────

test('renders small, medium and large widgets with valid Egern DSL', () => {
  const snapshot = snapshotFor();
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };

  const small = renderSnapshot('systemSmall', snapshot, meta);
  const medium = renderSnapshot('systemMedium', snapshot, meta);
  const large = renderSnapshot('systemLarge', snapshot, meta);
  validateWidget(small);
  validateWidget(medium);
  validateWidget(large);

  assert.equal(small.type, 'widget');
  assert.equal(small.refreshAfter, meta.refreshAfter);
  assert.equal(small.url, 'https://app.routerplus.com/console');
  assert.equal(small.backgroundGradient.type, 'linear');
  assert.deepEqual(small.backgroundGradient.colors, PLANS.plus.background);
  assert.equal(small.backgroundGradient.stops.length, PLANS.plus.background.length);

  const smallTexts = collectText(small);
  assert.ok(smallTexts.includes('RouterPlus'));
  assert.ok(smallTexts.includes('Pass Plus'));
  assert.ok(smallTexts.includes('DeepSeek 余额'));
  assert.ok(smallTexts.includes('$194.00'));
  assert.ok(smallTexts.includes('已用 25.5%'));
  assert.ok(smallTexts.includes('2/1续期'));
  assert.ok(!smallTexts.includes('首日可用 $5.00'), 'small should stay focused on core quota');
  assert.ok(!smallTexts.includes('总额 $260.00'), 'small should not compete with secondary totals');

  const mediumTexts = collectText(medium);
  assert.ok(mediumTexts.includes('DeepSeek 余额'));
  assert.ok(mediumTexts.includes('首日可用 $5.00'));
  assert.ok(mediumTexts.includes('更新于 14:00'));
  assert.ok(mediumTexts.includes('$194.00'));
  assert.ok(mediumTexts.includes('2月1日续期'));

  const largeTexts = collectText(large);
  assert.ok(largeTexts.includes('Pass Plus'));
  assert.ok(largeTexts.includes('本月总额 $260.00'));
  assert.ok(largeTexts.includes('首日额度 · 还可 $5.00'));
  assert.ok(largeTexts.includes('账户 · tm_vk_***test'));
  assert.ok(largeTexts.some((text) => text.includes('2027年') || text.includes('1月2日')));
  assert.ok(largeTexts.includes('按 DeepSeek 峰时价折算'));
  assert.ok(allNodes(large).some((node) => node.type === 'spacer' && node.flex === 1));
});

test('spreads the small widget across the full height with elastic spacers', () => {
  const snapshot = snapshotFor();
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const small = renderSnapshot('systemSmall', snapshot, meta);

  // 小号只有五块固定内容：品牌头、额度行、金额、进度条、页脚。
  // 每两块之间插一个等权 flex spacer，Egern 会把剩余高度均分，形成
  // “头顶、脚底、中间均匀铺开”，而不是把所有空白都堆在底部。
  assert.equal(small.padding, 14);
  assert.equal(small.gap, 0);
  assert.equal(small.children.length, 9);
  for (const index of [1, 3, 5, 7]) {
    assert.deepEqual(small.children[index], { type: 'spacer', flex: 1 }, `small spacer ${index}`);
  }
  for (const index of [0, 2, 4, 6, 8]) {
    assert.notEqual(small.children[index].type, 'spacer', `small content ${index}`);
  }

  assert.equal(small.children[0].type, 'stack', 'brand header stays at the top');
  assert.equal(small.children[8].type, 'stack', 'status footer is a row pinned at the bottom');
  assert.ok(collectText(small.children[2]).includes('DeepSeek 余额'));
  assert.ok(collectText(small.children[2]).includes('Pass Plus'));
  assert.equal(small.children[4].type, 'text');
  assert.equal(small.children[4].text, '$194.00');
  assert.equal(small.children[6].type, 'stack');
  assert.ok(collectText(small.children[8]).includes('已用 25.5%'));
  assert.ok(collectText(small.children[8]).includes('2/1续期'));
});

test('embeds the official RouterPlus favicon instead of hotlinking it', () => {
  const asset = readFileSync(new URL('../assets/routerplus-favicon.png', import.meta.url));
  const expected = `data:image/png;base64,${asset.toString('base64')}`;
  assert.equal(FAVICON_SRC, expected);
  assert.ok(FAVICON_SRC.length < 8192);
  // 官方 PNG 必须是方形位图；Egern 对非 0 0 起始的 SVG viewBox 会裁切/错位。
  assert.equal(asset.readUInt32BE(16), 192);
  assert.equal(asset.readUInt32BE(20), 192);

  const vector = readFileSync(new URL('../assets/routerplus-favicon.svg', import.meta.url), 'utf8');
  assert.ok(vector.includes('viewBox="0 0 32 32"'));
  assert.ok(!vector.includes('viewBox="265'));

  const snapshot = snapshotFor();
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  for (const family of ['systemSmall', 'systemMedium', 'systemLarge', 'systemExtraLarge']) {
    const rendered = renderSnapshot(family, snapshot, meta);
    validateWidget(rendered);
    const logo = allNodes(rendered).find((node) => node.type === 'image' && node.src === FAVICON_SRC);
    assert.ok(logo, `${family} should show the RouterPlus favicon`);
    assert.ok(logo.width >= 24 && logo.width === logo.height, `${family} favicon should be square and legible`);
    assert.equal(logo.resizeMode, 'contain');
    const remoteImages = allNodes(rendered).filter(
      (node) => node.type === 'image' && /^https?:\/\//i.test(String(node.src)),
    );
    assert.deepEqual(remoteImages, [], 'Egern image nodes must not hotlink remote URLs');
  }

  const error = renderError(
    'systemMedium',
    { kind: 'network', title: '暂时无法连接', message: '请检查网络后重试。', hint: '自动重试', short: '网络离线' },
    meta.refreshAfter,
  );
  validateWidget(error);
  assert.ok(allNodes(error).some((node) => node.type === 'image' && node.src === FAVICON_SRC));

  const notice = renderNotice('systemLarge', {
    title: '未找到 Pass 额度',
    message: '当前 Key 没有 Pass 窗口。',
    hint: '请检查 Key。',
    short: '无 Pass 额度',
    refreshAfter: meta.refreshAfter,
  });
  validateWidget(notice);
  assert.ok(allNodes(notice).some((node) => node.type === 'image' && node.src === FAVICON_SRC));
});

test('module template uses the RouterPlus favicon for the Egern module list', () => {
  const moduleYaml = readFileSync(new URL('../routerplus-pass.module.yaml', import.meta.url), 'utf8');
  const icon = moduleYaml.match(/^icon:\s*"([^"]+)"\s*$/m);
  assert.ok(icon, 'module YAML should declare a list icon');
  assert.equal(
    icon[1],
    'https://raw.githubusercontent.com/usxs/routerplus-pass-egern/main/assets/routerplus-favicon.png',
  );
  assert.ok(!moduleYaml.includes('bolt.fill'), 'module list should not fall back to the generic bolt symbol');
});

test('uses a responsive visual hierarchy across widget sizes', () => {
  const snapshot = snapshotFor();
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const small = renderSnapshot('systemSmall', snapshot, meta);
  const medium = renderSnapshot('systemMedium', snapshot, meta);
  const large = renderSnapshot('systemLarge', snapshot, meta);

  // Small 只保留核心信息：品牌、档位、余额、已用比例和续期日期。
  assert.equal(small.padding, 14);
  assert.ok(textIncludes(small, 'DeepSeek 余额'));
  assert.ok(textIncludes(small, '已用 25.5%'));
  assert.ok(textIncludes(small, 'Pass Plus'));
  assert.ok(textIncludes(small, '2/1续期'));
  assert.equal(collectText(small).filter((text) => text === 'DeepSeek 余额').length, 1);
  assert.ok(!textIncludes(small, '首日可用'));
  assert.ok(!textIncludes(small, '总额 '));

  // Medium 保留完整标签、已用比例和首日窗口，省掉重复的总卡片。
  assert.ok(textIncludes(medium, 'DeepSeek 余额'));
  assert.ok(textIncludes(medium, '已用 25.5%'));
  assert.ok(textIncludes(medium, '首日可用 $5.00'));
  assert.equal(medium.padding, 14);

  // Large 用单块首日面板收尾；不再嵌套旧版主视觉/指标卡，避免真机错位。
  assert.equal(large.padding, 18);
  const firstDayCard = large.children.find(
    (node) => node.type === 'stack' && node.direction === 'column' && textIncludes(node, '首日额度'),
  );
  assert.ok(firstDayCard);
  assert.ok(firstDayCard.padding);
  assert.equal(firstDayCard.borderWidth, 1);
  assert.ok(firstDayCard.borderRadius >= 14);
  assert.equal(
    firstDayCard.children.filter((node) => node.type === 'stack' && node.direction === 'column').length,
    0,
  );
  assert.ok(allNodes(large).some((node) => node.type === 'text' && node.text === '按 DeepSeek 峰时价折算'));
});

test('first-day copy disappears after the first subscription window ends', () => {
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const snapshot = snapshotFor();
  const medium = renderSnapshot('systemMedium', { ...snapshot, renewalSeen: true }, meta);
  const large = renderSnapshot('systemLarge', { ...snapshot, renewalSeen: true }, meta);
  const rectangular = renderSnapshot('accessoryRectangular', { ...snapshot, renewalSeen: true }, meta);
  assert.ok(!textIncludes(medium, '首日可用'));
  assert.ok(textIncludes(medium, '总额 $260.00'));
  assert.ok(!textIncludes(large, '首日额度'));
  assert.ok(textIncludes(large, '本月总额 $260.00'));
  assert.ok(!textIncludes(rectangular, '首日可用'));
  assert.ok(textIncludes(rectangular, '已用 25.5%'));
});

test('renders carryover total with an approximation marker', () => {
  const snapshot = snapshotFor({ label: 'Pass, $340 left', usedPercent: 8, firstDay: null });
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const medium = renderSnapshot('systemMedium', snapshot, meta);
  const large = renderSnapshot('systemLarge', snapshot, meta);
  validateWidget(medium);
  validateWidget(large);
  assert.ok(textIncludes(medium, '总额 ≈ $'));
  assert.ok(textIncludes(large, '含结转'));
  assert.ok(textIncludes(large, '≈ $'));
});

test('renders exhausted and unpaid states with warning copy', () => {
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };

  const exhausted = renderSnapshot(
    'systemMedium',
    snapshotFor({ label: 'Pass, $0 left', usedPercent: 100, firstDay: null }),
    meta,
  );
  validateWidget(exhausted);
  assert.ok(textIncludes(exhausted, '额度已用尽'));
  assert.ok(textIncludes(exhausted, '$0.00'));

  const unpaid = renderSnapshot(
    'systemMedium',
    snapshotFor({ label: 'Pass, renewal not paid', usedPercent: 7, firstDay: null }),
    meta,
  );
  validateWidget(unpaid);
  assert.ok(textIncludes(unpaid, '续费未支付'));
  assert.ok(textIncludes(unpaid, 'Pass 已暂停'));
  assert.ok(textIncludes(unpaid, '$0.00'));
  assert.ok(!textIncludes(unpaid, '额度已用尽'));

  const smallUnpaid = renderSnapshot(
    'systemSmall',
    snapshotFor({ label: 'Pass, renewal not paid', usedPercent: 7, firstDay: null }),
    meta,
  );
  validateWidget(smallUnpaid);
  assert.ok(textIncludes(smallUnpaid, 'Pass 已暂停'));
  assert.ok(textIncludes(smallUnpaid, '续费未支付'));
  assert.ok(!textIncludes(smallUnpaid, '已用 7%'));
});

test('renders stale cache wording when offline', () => {
  const snapshot = snapshotFor();
  const meta = {
    now: NOW + 3600000,
    stale: true,
    staleAt: NOW + 3600000,
    refreshAfter: new Date(NOW + 3600000 + 300000).toISOString(),
  };
  const small = renderSnapshot('systemSmall', snapshot, meta);
  const medium = renderSnapshot('systemMedium', snapshot, meta);
  validateWidget(small);
  validateWidget(medium);
  assert.ok(textIncludes(small, '缓存 14:00'));
  assert.ok(textIncludes(medium, '离线缓存 ·'));
  assert.ok(textIncludes(medium, '$194.00'));
});

test('renders unknown tier with a hint instead of misleading totals', () => {
  const unknown = snapshotFor({ label: 'Pass, $1,000 left', usedPercent: 10, firstDay: null });
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  for (const family of ['systemSmall', 'systemMedium', 'systemLarge']) {
    const rendered = renderSnapshot(family, unknown, meta);
    validateWidget(rendered);
    const texts = collectText(rendered).join(' | ');
    assert.ok(texts.includes('待识别') || texts.includes('可设 PASS_TIER'), texts);
    assert.ok(texts.includes('$1,000.00'), texts);
  }
});

test('renders all accessory families', () => {
  const snapshot = snapshotFor();
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const inline = renderSnapshot('accessoryInline', snapshot, meta);
  const circular = renderSnapshot('accessoryCircular', snapshot, meta);
  const rectangular = renderSnapshot('accessoryRectangular', snapshot, meta);
  for (const rendered of [inline, circular, rectangular]) validateWidget(rendered);
  assert.ok(textIncludes(inline, 'Plus · 余额 $194.00'));
  assert.ok(!textIncludes(inline, 'RouterPlus'));
  assert.ok(textIncludes(circular, '余额'));
  assert.ok(textIncludes(circular, '$194'));
  assert.ok(textIncludes(circular, 'Plus · 剩 75%'));
  assert.ok(textIncludes(rectangular, 'RouterPlus Pass Plus'));
  assert.ok(textIncludes(rectangular, '余额 $194.00'));
});

test('shows balance on every lock screen family across all tiers', () => {
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const cases = [
    { key: 'pass', label: 'Pass, $100 left', usedPercent: 20, badge: 'Pass', longName: 'RouterPlus Pass', amount: '$100.00', compact: '$100', remaining: 80 },
    { key: 'plus', label: 'Pass, $194 left', usedPercent: 25.5, badge: 'Plus', longName: 'RouterPlus Pass Plus', amount: '$194.00', compact: '$194', remaining: 75 },
    { key: 'max', label: 'Pass, $1,500 left', usedPercent: 0, badge: 'Max', longName: 'RouterPlus Pass Max', amount: '$1,500.00', compact: '$1.5K', remaining: 100 },
  ];
  for (const item of cases) {
    const snapshot = snapshotFor({ label: item.label, usedPercent: item.usedPercent, firstDay: null });
    assert.equal(snapshot.tier, item.key);
    const inline = renderSnapshot('accessoryInline', snapshot, meta);
    const circular = renderSnapshot('accessoryCircular', snapshot, meta);
    const rectangular = renderSnapshot('accessoryRectangular', snapshot, meta);
    for (const rendered of [inline, circular, rectangular]) validateWidget(rendered);
    assert.ok(textIncludes(inline, `${item.badge} · 余额 ${item.amount}`));
    assert.ok(!textIncludes(inline, 'RouterPlus'));
    assert.ok(textIncludes(circular, '余额'));
    assert.ok(textIncludes(circular, item.compact));
    assert.ok(textIncludes(circular, `${item.badge} · 剩 ${item.remaining}%`));
    assert.ok(textIncludes(rectangular, item.longName));
    assert.ok(textIncludes(rectangular, `余额 ${item.amount}`));
  }
});

test('lock screen shows explicit exhausted and unpaid status', () => {
  const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
  const exhausted = snapshotFor({ label: 'Pass, $0 left', usedPercent: 100, firstDay: null }, { tierOverride: 'plus' });
  assert.equal(exhausted.status, 'exhausted');
  assert.ok(textIncludes(renderSnapshot('accessoryInline', exhausted, meta), 'Plus · 已用尽'));
  assert.ok(textIncludes(renderSnapshot('accessoryCircular', exhausted, meta), 'Plus · 已用尽'));
  assert.ok(textIncludes(renderSnapshot('accessoryRectangular', exhausted, meta), '余额 $0.00 · 已用尽'));

  const unpaid = snapshotFor({ label: 'Pass, renewal not paid', usedPercent: 7, firstDay: null }, { tierOverride: 'plus' });
  assert.equal(unpaid.status, 'unpaid');
  assert.ok(textIncludes(renderSnapshot('accessoryInline', unpaid, meta), '已停用'));
  const circular = renderSnapshot('accessoryCircular', unpaid, meta);
  assert.ok(textIncludes(circular, '余额'));
  assert.ok(textIncludes(circular, '· 已停用'));
  assert.ok(textIncludes(renderSnapshot('accessoryRectangular', unpaid, meta), '额度已暂停 · 续费未支付'));
});

test('renders every visual state through the DSL validator', () => {
  const snapshots = [
    snapshotFor(),
    snapshotFor({ label: 'Pass, $93.00 left', usedPercent: 25.5, firstDay: null }),
    snapshotFor({ label: 'Pass, $1,314.90 left', usedPercent: 12.34, firstDay: null }),
    snapshotFor({ label: 'Pass, $340 left', usedPercent: 8, firstDay: null }),
    snapshotFor({ label: 'Pass, $0 left', usedPercent: 99.9, firstDay: null }),
    snapshotFor({ label: 'Pass, $0 left', usedPercent: 100, firstDay: null }),
    snapshotFor({ label: 'Pass, renewal not paid', usedPercent: 7, firstDay: null }),
    snapshotFor({ label: 'Pass, $1,000 left', usedPercent: 10, firstDay: null }),
    snapshotFor(
      { label: 'Pass, $0 left', usedPercent: 99.9, firstDay: { id: 'pass-first-day', label: 'First day, $0 left', usedPercent: 99.9, resetsAt: FIRST_DAY_RESET } },
    ),
  ];
  const families = [
    'systemSmall',
    'systemMedium',
    'systemLarge',
    'systemExtraLarge',
    'accessoryInline',
    'accessoryCircular',
    'accessoryRectangular',
  ];
  for (const snapshot of snapshots) {
    for (const family of families) {
      const meta = { now: NOW, refreshAfter: new Date(NOW + 900000).toISOString(), stale: false };
      validateWidget(renderSnapshot(family, snapshot, meta));
      validateWidget(renderSnapshot(family, snapshot, { ...meta, stale: true, staleAt: NOW + 3600000 }));
    }
  }
});

test('renders error and notice widgets for every family', () => {
  const errors = [
    { kind: 'missing-key', title: '未配置 API Key', message: '请在 Env 中添加密钥。', hint: '填入 tm_vk_ 开头的 Key。', short: '未配置 Key' },
    { kind: 'auth', title: 'API Key 无效', message: '请检查密钥。', hint: 'HTTP 401', short: 'Key 无效' },
    { kind: 'network', title: '暂时无法连接', message: '请检查网络。', hint: '将在下次刷新时自动重试。', short: '网络离线' },
  ];
  const notice = {
    title: '未找到 Pass 额度',
    message: '当前 API Key 的响应中没有 pass 窗口。',
    hint: '该接口只展示 Pass 套餐提供的额度窗口。',
    short: '无 Pass 额度',
    refreshAfter: new Date(NOW + 1800000).toISOString(),
  };
  for (const family of [
    'systemSmall',
    'systemMedium',
    'systemLarge',
    'systemExtraLarge',
    'accessoryInline',
    'accessoryCircular',
    'accessoryRectangular',
  ]) {
    for (const error of errors) {
      const rendered = renderError(family, error, new Date(NOW + 600000).toISOString());
      validateWidget(rendered);
      if (family === 'systemSmall' || family === 'systemMedium') {
        assert.ok(textIncludes(rendered, error.title));
        assert.ok(textIncludes(rendered, 'RouterPlus'));
      }
    }
    const renderedNotice = renderNotice(family, notice);
    validateWidget(renderedNotice);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. 端到端（mocked ctx）与缓存
// ─────────────────────────────────────────────────────────────────────────────

test('default export requests the correct endpoint with the configured key', async () => {
  const storage = new MemoryStorage();
  const { ctx, calls } = makeCtx({ response: jsonResponse(rawQuota()), storage });
  const rendered = await widget(ctx);
  validateWidget(rendered);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, API_URL);
  assert.equal(calls[0].url, 'https://api.routerplus.com/v1/usage/t3code');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${API_KEY}`);
  assert.equal(calls[0].options.timeout, 12000);
  assert.ok(textIncludes(rendered, 'Pass Plus'));
  assert.equal(rendered.refreshAfter, new Date(NOW + 15 * 60000).toISOString());

  // 本地缓存不保存原始 API Key。
  const saved = storage.writes.at(-1);
  assert.ok(saved && saved.profiles);
  assert.ok(!JSON.stringify(saved).includes(API_KEY));
  assert.deepEqual(Object.keys(saved.profiles), [keyFingerprint(`${API_URL}|${API_KEY}`)]);
});

test('supports API key aliases, forced tier and refresh/timeout configuration', async () => {
  const { ctx, calls } = makeCtx({
    env: {
      TM_API_KEY: '  "tm_vk_alias_key"  ',
      PASS_TIER: 'max',
      REFRESH_MINUTES: '999',
      TIMEOUT_MS: '1000',
    },
    response: jsonResponse(rawQuota()),
  });
  const rendered = await widget(ctx);
  validateWidget(rendered);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tm_vk_alias_key');
  assert.equal(calls[0].options.timeout, 3000);
  assert.equal(rendered.refreshAfter, new Date(NOW + 240 * 60000).toISOString());
  assert.ok(textIncludes(rendered, 'Pass Max'));
});

test('missing or management key shows configuration help without making an HTTP request', async () => {
  const missing = makeCtx({ env: {} });
  const missingWidget = await widget(missing.ctx);
  validateWidget(missingWidget);
  assert.equal(missing.calls.length, 0);
  assert.ok(textIncludes(missingWidget, '未配置 API Key'));
  assert.ok(textIncludes(missingWidget, 'ROUTERPLUS_API_KEY'));
  assert.equal(missingWidget.refreshAfter, new Date(NOW + 60 * 60000).toISOString());

  const management = makeCtx({ env: { ROUTERPLUS_API_KEY: 'tm_mk_management_secret' } });
  const managementWidget = await widget(management.ctx);
  validateWidget(managementWidget);
  assert.equal(management.calls.length, 0);
  assert.ok(textIncludes(managementWidget, '请使用 API Key'));
  assert.ok(!JSON.stringify(managementWidget).includes('tm_mk_management_secret'));
});

test('401/403/404/429/5xx produce friendly errors and 429/5xx use cache', async () => {
  const cases = [
    [401, 'API Key 无效', 15, false],
    [403, '无权读取额度', 15, false],
    [404, '额度接口不可用', 30, false],
    [429, '请求过于频繁', 5, true],
    [500, 'RouterPlus 服务异常', 5, true],
    [503, 'RouterPlus 服务异常', 5, true],
  ];
  for (const [status, title, refreshMinutes, usesCache] of cases) {
    const storage = new MemoryStorage();
    const ok = makeCtx({ response: jsonResponse(rawQuota()), storage });
    await widget(ok.ctx);
    const failed = makeCtx({
      response: { status, text: async () => '{"error":"upstream"}', json: async () => ({ error: 'upstream' }) },
      storage,
      now: NOW + 1000,
    });
    const rendered = await widget(failed.ctx);
    validateWidget(rendered);
    if (usesCache) {
      assert.ok(textIncludes(rendered, '离线缓存'), `${status} should use cache`);
      assert.ok(textIncludes(rendered, 'Pass Plus'));
    } else {
      assert.ok(textIncludes(rendered, title), `${status}: ${collectText(rendered).join(' | ')}`);
      assert.ok(!textIncludes(rendered, '离线缓存'));
      assert.equal(rendered.refreshAfter, new Date(NOW + 1000 + refreshMinutes * 60000).toISOString());
    }
  }
});

test('network failure uses a valid cached snapshot, then surfaces an error after the cycle ends', async () => {
  const storage = new MemoryStorage();
  const ok = makeCtx({ response: jsonResponse(rawQuota()), storage });
  await widget(ok.ctx);

  const offline = makeCtx({ networkError: true, storage, now: NOW + 30 * 60000 });
  const cached = await widget(offline.ctx);
  validateWidget(cached);
  assert.ok(textIncludes(cached, '离线缓存'));
  assert.ok(textIncludes(cached, '$194.00'));
  assert.equal(cached.refreshAfter, new Date(NOW + 30 * 60000 + 5 * 60000).toISOString());

  // 周期重置后旧缓存不再可信。
  const afterReset = makeCtx({
    networkError: true,
    storage,
    now: Date.parse(CYCLE) + 60000,
  });
  const expired = await widget(afterReset.ctx);
  validateWidget(expired);
  assert.ok(textIncludes(expired, '暂时无法连接'));
  assert.ok(!textIncludes(expired, '离线缓存'));
  assert.ok(textIncludes(expired, 'HTTP') === false);
});

test('invalid JSON and malformed payloads give a data error, with cache fallback when possible', async () => {
  const bad = makeCtx({
    response: { status: 200, text: async () => '<html>not json</html>' },
  });
  const badWidget = await widget(bad.ctx);
  validateWidget(badWidget);
  assert.ok(textIncludes(badWidget, '返回数据异常'));
  assert.equal(badWidget.refreshAfter, new Date(NOW + 5 * 60000).toISOString());

  const malformed = makeCtx({ response: jsonResponse({ accounts: 'nope' }) });
  const malformedWidget = await widget(malformed.ctx);
  validateWidget(malformedWidget);
  assert.ok(textIncludes(malformedWidget, '返回数据异常'));

  // 有缓存时 malformed 也回退缓存，而不是让桌面小组件变空。
  const storage = new MemoryStorage();
  const ok = makeCtx({ response: jsonResponse(rawQuota()), storage });
  await widget(ok.ctx);
  const transient = makeCtx({ response: jsonResponse({ accounts: 'nope' }), storage, now: NOW + 1000 });
  const stale = await widget(transient.ctx);
  assert.ok(textIncludes(stale, '离线缓存'));
  assert.ok(textIncludes(stale, 'Pass Plus'));
});

test('a key without pass windows renders a notice, not a fabricated quota', async () => {
  const storage = new MemoryStorage();
  const { ctx } = makeCtx({
    response: jsonResponse({
      accounts: [{ label: 'prepaid', windows: [{ id: 'prepaid', usedPercent: 3, label: '$5 used' }] }],
    }),
    storage,
  });
  const rendered = await widget(ctx);
  validateWidget(rendered);
  assert.ok(textIncludes(rendered, '未找到 Pass 额度'));
  assert.ok(!textIncludes(rendered, 'DeepSeek 余额'));
  assert.equal(storage.writes.length, 0);
});

test('ambiguous second refresh in the same cycle uses the cached tier', async () => {
  const storage = new MemoryStorage();
  const first = makeCtx({ response: jsonResponse(rawQuota()), storage });
  const firstWidget = await widget(first.ctx);
  assert.ok(textIncludes(firstWidget, 'Pass Plus'));

  const second = makeCtx({
    response: jsonResponse(rawQuota({ label: 'Pass, $0 left', usedPercent: 99.9, firstDay: null })),
    storage,
    now: NOW + 3600000,
  });
  const secondWidget = await widget(second.ctx);
  validateWidget(secondWidget);
  assert.ok(textIncludes(secondWidget, 'Pass Plus'));
  assert.ok(!textIncludes(secondWidget, '档位待识别'));

  const saved = storage.writes.at(-1);
  const profile = Object.values(saved.profiles)[0];
  assert.equal(profile.tier, 'plus');
  assert.equal(profile.entitlementUsd, 260);
  assert.equal(profile.cycleResetMs, Date.parse(CYCLE));
});

test('persists renewal detection and stops showing first-day quota on later cycles', async () => {
  const storage = new MemoryStorage();
  const first = makeCtx({ response: jsonResponse(rawQuota()), storage });
  const firstWidget = await widget(first.ctx);
  assert.ok(textIncludes(firstWidget, '首日可用 $5.00'));
  const savedFirst = Object.values(storage.writes.at(-1).profiles)[0];
  assert.equal(savedFirst.firstSeenAt, NOW);
  assert.equal(savedFirst.renewalSeen, false);

  const renewal = makeCtx({
    response: jsonResponse(rawQuota({
      label: 'Pass, $194 left',
      usedPercent: 25.5,
      resetsAt: '2027-03-01T00:00:00.000Z',
      firstDay: {
        id: 'pass-first-day',
        label: 'First day, $5 left',
        usedPercent: 75,
        resetsAt: '2027-03-01T10:00:00.000Z',
      },
    })),
    storage,
    now: Date.parse('2027-03-01T06:00:00.000Z'),
  });
  const renewalWidget = await widget(renewal.ctx);
  validateWidget(renewalWidget);
  assert.ok(!textIncludes(renewalWidget, '首日可用'));
  assert.ok(textIncludes(renewalWidget, '总额 $260.00'));
  const savedRenewal = Object.values(storage.writes.at(-1).profiles)[0];
  assert.equal(savedRenewal.renewalSeen, true);

  const large = makeCtx({
    family: 'systemLarge',
    response: jsonResponse(rawQuota({
      label: 'Pass, $194 left',
      usedPercent: 25.5,
      resetsAt: '2027-03-01T00:00:00.000Z',
      firstDay: {
        id: 'pass-first-day',
        label: 'First day, $5 left',
        usedPercent: 75,
        resetsAt: '2027-03-01T10:00:00.000Z',
      },
    })),
    storage,
    now: Date.parse('2027-03-01T06:15:00.000Z'),
  });
  const largeWidget = await widget(large.ctx);
  validateWidget(largeWidget);
  assert.ok(!textIncludes(largeWidget, '首日额度'));
});

test('retains cached tier when the account renews unsuccessfully and ignores expired cache', async () => {
  const storage = new MemoryStorage();
  const first = makeCtx({ response: jsonResponse(rawQuota()), storage });
  await widget(first.ctx);

  const unpaid = makeCtx({
    response: jsonResponse(rawQuota({ label: 'Pass, renewal not paid', usedPercent: 7, firstDay: null, resetsAt: '2027-03-01T00:00:00.000Z' })),
    storage,
    now: NOW + 3600000,
  });
  const rendered = await widget(unpaid.ctx);
  validateWidget(rendered);
  assert.ok(textIncludes(rendered, 'Pass Plus'));
  assert.ok(textIncludes(rendered, '续费未支付'));
  assert.ok(textIncludes(rendered, '$0.00'));
});

test('isReusableSnapshot guards cycle expiry and window age', () => {
  const last = snapshotFor();
  assert.equal(isReusableSnapshot(last, NOW + 60000), true);
  assert.equal(isReusableSnapshot(last, Date.parse(CYCLE) + 1), false);
  assert.equal(isReusableSnapshot({ ...last, cycleResetMs: null }, NOW + 6 * 86400000), true);
  assert.equal(isReusableSnapshot({ ...last, cycleResetMs: null }, NOW + 8 * 86400000), false);
  assert.equal(isReusableSnapshot(null, NOW), false);
});

test('accessory and extraLarge families work through the default export', async () => {
  for (const family of ['systemExtraLarge', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular']) {
    const { ctx } = makeCtx({ family, response: jsonResponse(rawQuota()) });
    const rendered = await widget(ctx);
    validateWidget(rendered);
  }
});
