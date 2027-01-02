/**
 * RouterPlus Pass — Egern 小组件
 *
 * 数据源：GET https://api.routerplus.com/v1/usage/t3code
 * 只读取小组件自己的 API Key 对应的 usage，不发送任何管理密钥。
 *
 * 环境变量：
 *   ROUTERPLUS_API_KEY  必填，tm_vk_ 开头的 RouterPlus API Key（别名：TM_API_KEY、API_KEY）
 *   PASS_TIER           可选，auto / pass / plus / max；仅在极少数无法自动识别时手动指定
 *   REFRESH_MINUTES     可选，正常刷新间隔，默认 15 分钟，范围 5–240
 *   TIMEOUT_MS          可选，请求超时，默认 12000 ms，范围 3000–30000
 *
 * 说明：
 *   1. RouterPlus 的 pass 窗口 label 是 "Pass, $93 left" 这类通用文案，通常不会写档位。
 *   2. 档位根据当前周期总额推断：Pass $125，Pass Plus $260 起（含 Pass 结转最多 $385），
 *      Pass Max $1,500 起（含 Plus 结转最多 $1,885）。结转判断会保留余量，不会把某档的
 *      剩余额度截断为档位原价，因此本周期显示的是“实际可用的 DeepSeek 余额”。
 *   3. 额度接口把已用百分比向下取整到两位小数；脚本用这个误差范围与金额一起推断，
 *      并把成功识别结果缓存在本机（按 API Key 指纹隔离），以应对临近用尽/离线刷新。
 *   4. Pass 的 $1 按 DeepSeek 峰时定价计，所以剩余美元金额就是 DeepSeek 余额。
 */

const API_URL = 'https://api.routerplus.com/v1/usage/t3code';
const CONSOLE_URL = 'https://app.routerplus.com/console';
const STORE_KEY = 'routerplus-pass-widget-v1';
const STORE_VERSION = 1;
const MAX_PROFILES = 3;
const DEFAULT_REFRESH_MINUTES = 15;
const STALE_REFRESH_MINUTES = 5;
const FIRST_DAY_SHARE = 0.2;
const FIRST_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const TIER_ORDER = ['pass', 'plus', 'max'];

const COLORS = {
  white: '#FFFFFF',
  secondary: '#FFFFFFC4',
  tertiary: '#FFFFFF8A',
  divider: '#FFFFFF1A',
  surface: '#FFFFFF0D',
  surfaceBorder: '#FFFFFF1A',
  warning: '#FFC27A',
  warningSoft: '#FFC27A24',
};

/**
 * RouterPlus 控制台官方 favicon（https://app.routerplus.com/favicon.svg，2027-01-02 抓取）。
 * Egern 的 image.src 不支持远程 http(s) 地址，只支持 SF Symbol 和 data URI。
 * 真机验证发现 Egern 对非零原点 viewBox 的 SVG 会错误裁切，因此这里内嵌由
 * assets/routerplus-favicon.svg（已规范化为 0 0 32 32）栅格化得到的 192px PNG，
 * 避免不同 SVG 渲染器对 viewBox 的处理差异。源文件与 PNG 都在 assets/。
 */
const FAVICON_SRC =
  'data:image/png;base64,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';

/**
 * 档位额度的公开口径：
 * - Pass：每月 $125。
 * - Pass Plus：每月 $260；从 Pass 升级时结转旧档未用额度，所以本周期最多 $385。
 * - Pass Max：每月 $1,500；从 Plus（其中可能还含更早的 Pass 结转）升级时结转，
 *   本周期最多 $1,885。
 *
 * 当前 Pass Plus / Max 可能显示 Sold out，不影响老用户继续使用这些档位。
 */
const PLANS = {
  pass: {
    key: 'pass',
    badge: 'Pass',
    shortBadge: 'Pass',
    longName: 'RouterPlus Pass',
    baseUsd: 125,
    minUsd: 125,
    maxUsd: 125,
    accent: '#7DC4FF',
    accentSoft: '#7DC4FF26',
    background: ['#07111F', '#0C2545', '#123B66'],
  },
  plus: {
    key: 'plus',
    badge: 'Pass Plus',
    shortBadge: 'Plus',
    longName: 'RouterPlus Pass Plus',
    baseUsd: 260,
    minUsd: 260,
    maxUsd: 385,
    accent: '#D6B0FF',
    accentSoft: '#D6B0FF24',
    background: ['#100D20', '#1D183D', '#362861'],
  },
  max: {
    key: 'max',
    badge: 'Pass Max',
    shortBadge: 'Max',
    longName: 'RouterPlus Pass Max',
    baseUsd: 1500,
    minUsd: 1500,
    maxUsd: 1885,
    accent: '#FFD36E',
    accentSoft: '#FFD36E22',
    background: ['#181107', '#2C2010', '#4B3418'],
  },
  unknown: {
    key: 'unknown',
    badge: '档位待识别',
    shortBadge: '待识别',
    longName: 'RouterPlus Pass',
    baseUsd: null,
    minUsd: null,
    maxUsd: null,
    accent: '#A9C7FF',
    accentSoft: '#A9C7FF22',
    background: ['#081221', '#13253F', '#1F3A5C'],
  },
};

const ERROR_BACKGROUND = {
  type: 'linear',
  colors: ['#0B1120', '#192A46', '#263E63'],
  stops: [0, 0.55, 1],
  startPoint: { x: 0, y: 0 },
  endPoint: { x: 1, y: 1 },
};

// ─────────────────────────────────────────────────────────────────────────────
// 入口
// ─────────────────────────────────────────────────────────────────────────────

export default async function routerPlusPassWidget(ctx = {}) {
  const family = normalizeFamily(ctx.widgetFamily);
  const config = readConfig(ctx);
  const startedAt = currentTime(ctx);

  if (!config.key) {
    return renderError(
      family,
      makeFacingError({
        kind: 'missing-key',
        title: '未配置 API Key',
        message: '请在 Egern 的脚本或小组件 Env 中添加 ROUTERPLUS_API_KEY。',
        hint: '填入 tm_vk_ 开头的 RouterPlus API Key 即可。',
        short: '未配置 Key',
        refreshMinutes: 60,
      }),
      refreshAt(startedAt, 60),
    );
  }

  if (/^tm_mk_/i.test(config.key)) {
    return renderError(
      family,
      makeFacingError({
        kind: 'management-key',
        title: '请使用 API Key',
        message: '检测到 tm_mk_ 开头的管理密钥。额度小组件应填写 tm_vk_ 开头的 RouterPlus API Key。',
        hint: '在控制台 → API Keys 中复制普通 API Key。',
        short: '需要 API Key',
        refreshMinutes: 60,
      }),
      refreshAt(startedAt, 60),
    );
  }

  const fingerprint = keyFingerprint(`${API_URL}|${config.key}`);
  const store = loadStore(ctx);
  const cachedProfile = store.profiles[fingerprint] || null;

  let response;
  try {
    response = await requestUsage(ctx, config);
  } catch (err) {
    const error = toFacingError(err);
    const now = currentTime(ctx);
    const last = cachedProfile && cachedProfile.last;

    if (error.retryable && isReusableSnapshot(last, now)) {
      return renderSnapshot(family, last, {
        now,
        stale: true,
        refreshAfter: refreshAt(now, STALE_REFRESH_MINUTES),
      });
    }

    return renderError(
      family,
      error,
      refreshAt(now, error.refreshMinutes || 10),
    );
  }

  let quota;
  let snapshot;
  try {
    quota = parseQuotaPayload(response.body);
    if (!quota.found) {
      return renderNotice(family, {
        title: '未找到 Pass 额度',
        message: '当前 API Key 的响应中没有 pass 窗口。请确认它属于默认工作区的 RouterPlus 账户，而不是路由策略或仅有预付余额的 Key。',
        hint: '该接口只展示 Pass 套餐提供的额度窗口。',
        short: '无 Pass 额度',
        refreshAfter: refreshAt(currentTime(ctx), 30),
      });
    }

    const now = currentTime(ctx);
    snapshot = buildSnapshot(quota, {
      now,
      tierOverride: config.tierOverride,
      cachedProfile,
    });
  } catch (err) {
    const error = toFacingError(err, { retryable: true, refreshMinutes: STALE_REFRESH_MINUTES });
    const now = currentTime(ctx);
    const last = cachedProfile && cachedProfile.last;

    if (error.retryable && isReusableSnapshot(last, now)) {
      return renderSnapshot(family, last, {
        now,
        stale: true,
        refreshAfter: refreshAt(now, STALE_REFRESH_MINUTES),
      });
    }

    return renderError(
      family,
      error,
      refreshAt(now, error.refreshMinutes || STALE_REFRESH_MINUTES),
    );
  }

  saveProfile(ctx, fingerprint, snapshot, config);

  return renderSnapshot(family, snapshot, {
    now: currentTime(ctx),
    stale: false,
    refreshAfter: refreshAt(currentTime(ctx), config.refreshMinutes),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 配置、请求、错误
// ─────────────────────────────────────────────────────────────────────────────

function currentTime(ctx) {
  return ctx && Number.isFinite(ctx.now) ? ctx.now : Date.now();
}

function refreshAt(now, minutes) {
  return new Date(now + minutes * 60000).toISOString();
}

function normalizeFamily(value) {
  const raw = String(value || 'systemMedium').trim().toLowerCase();
  switch (raw) {
    case 'systemsmall':
    case 'small':
      return 'systemSmall';
    case 'systemmedium':
    case 'medium':
      return 'systemMedium';
    case 'systemlarge':
    case 'large':
      return 'systemLarge';
    case 'systemextralarge':
    case 'extralarge':
      return 'systemExtraLarge';
    case 'accessoryinline':
      return 'accessoryInline';
    case 'accessorycircular':
      return 'accessoryCircular';
    case 'accessoryrectangular':
      return 'accessoryRectangular';
    default:
      return raw.startsWith('accessory') ? 'accessoryRectangular' : 'systemMedium';
  }
}

function readConfig(ctx) {
  const env = ctx && ctx.env ? ctx.env : {};
  const key = normalizeApiKey(envValue(env, ['ROUTERPLUS_API_KEY', 'TM_API_KEY', 'API_KEY']));
  const tierOverride = parseTierOverride(envValue(env, ['PASS_TIER', 'PLAN_TIER', 'TIER']));
  const refreshValue = envValue(env, ['REFRESH_MINUTES', 'REFRESH_MIN', 'refreshMinutes']);
  const timeoutValue = envValue(env, ['TIMEOUT_MS', 'TIMEOUT']);
  const refresh = refreshValue === '' ? NaN : Number(refreshValue);
  const timeout = timeoutValue === '' ? NaN : Number(timeoutValue);

  return {
    key,
    tierOverride,
    refreshMinutes: Number.isFinite(refresh) ? clamp(refresh, 5, 240) : DEFAULT_REFRESH_MINUTES,
    timeoutMs: Number.isFinite(timeout) ? clamp(timeout, 3000, 30000) : 12000,
  };
}

function envValue(env, keys) {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(env, key)) continue;
    const value = env[key];
    if (value != null && String(value).trim() !== '') return String(value).trim();
  }
  return '';
}

function normalizeApiKey(raw) {
  let value = String(raw || '').trim();
  value = value.replace(/^['"]|['"]$/g, '').trim();
  value = value.replace(/^Bearer\s+/i, '').trim();
  value = value.replace(/^['"]|['"]$/g, '').trim();
  return value;
}

function parseTierOverride(value) {
  const token = String(value || '')
    .toLowerCase()
    .replace(/routerplus/g, '')
    .replace(/[^a-z]/g, '');
  if (!token || token === 'auto') return null;
  if (token === 'pass' || token === 'base' || token === 'standard') return 'pass';
  if (token.includes('plus')) return 'plus';
  if (token.includes('max')) return 'max';
  return null;
}

async function requestUsage(ctx, config) {
  let response;
  try {
    response = await ctx.http.get(API_URL, {
      headers: {
        Authorization: `Bearer ${config.key}`,
        Accept: 'application/json',
        'User-Agent': 'RouterPlus-Pass-Egern-Widget/1.0',
      },
      timeout: config.timeoutMs,
    });
  } catch (err) {
    throw makeFacingError({
      kind: 'network',
      title: '暂时无法连接',
      message: '无法连接 RouterPlus，请检查网络、代理或 DNS 设置。',
      hint: '将在下次刷新时自动重试。',
      short: '网络离线',
      retryable: true,
      refreshMinutes: STALE_REFRESH_MINUTES,
      cause: err,
    });
  }

  const status = responseStatus(response);
  const text = await readResponseText(response);

  if (status === 401) {
    throw makeFacingError({
      kind: 'auth',
      title: 'API Key 无效',
      message: '请检查密钥是否填写完整、已启用且没有过期。',
      hint: 'HTTP 401 · 可在 RouterPlus 控制台重新生成 API Key。',
      short: 'Key 无效',
      refreshMinutes: 15,
    });
  }
  if (status === 403) {
    throw makeFacingError({
      kind: 'forbidden',
      title: '无权读取额度',
      message: '该密钥可能受到 IP 或区域限制，或当前账号无权访问该接口。',
      hint: 'HTTP 403',
      short: '无权访问',
      refreshMinutes: 15,
    });
  }
  if (status === 404) {
    throw makeFacingError({
      kind: 'not-found',
      title: '额度接口不可用',
      message: 'RouterPlus 未找到 /v1/usage/t3code，接口可能已经调整。',
      hint: 'HTTP 404',
      short: '接口不可用',
      refreshMinutes: 30,
    });
  }
  if (status === 429) {
    throw makeFacingError({
      kind: 'rate-limit',
      title: '请求过于频繁',
      message: '额度接口暂时限流，稍后会自动重试。',
      hint: 'HTTP 429',
      short: '稍后重试',
      retryable: true,
      refreshMinutes: STALE_REFRESH_MINUTES,
    });
  }
  if (status >= 500) {
    throw makeFacingError({
      kind: 'server',
      title: 'RouterPlus 服务异常',
      message: '额度服务暂时不可用，稍后会自动重试。',
      hint: `HTTP ${status}`,
      short: '服务异常',
      retryable: true,
      refreshMinutes: STALE_REFRESH_MINUTES,
    });
  }
  if (status < 200 || status >= 300) {
    throw makeFacingError({
      kind: 'http',
      title: '请求失败',
      message: 'RouterPlus 返回了异常状态，稍后会自动重试。',
      hint: `HTTP ${status}`,
      short: '请求失败',
      retryable: status === 408 || status === 425 || status >= 500,
      refreshMinutes: 10,
    });
  }

  let body = null;
  try {
    body = JSON.parse(text);
  } catch (err) {
    throw makeFacingError({
      kind: 'invalid-json',
      title: '返回数据异常',
      message: '额度接口返回了无法识别的内容，稍后会自动重试。',
      hint: '将优先保留上次成功获取的缓存数据。',
      short: '数据异常',
      retryable: true,
      refreshMinutes: STALE_REFRESH_MINUTES,
    });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw makeFacingError({
      kind: 'invalid-json',
      title: '返回数据异常',
      message: '额度接口返回了空数据或非对象结构，稍后会自动重试。',
      hint: '将优先保留上次成功获取的缓存数据。',
      short: '数据异常',
      retryable: true,
      refreshMinutes: STALE_REFRESH_MINUTES,
    });
  }

  return { status, body };
}

function responseStatus(response) {
  const status = Number(response && (response.status ?? response.statusCode));
  return Number.isFinite(status) ? status : 0;
}

async function readResponseText(response) {
  if (!response) return '';
  try {
    if (typeof response.text === 'function') {
      const value = await response.text();
      return typeof value === 'string' ? value : String(value ?? '');
    }
  } catch (err) {
    // 个别 Egern 版本在非 2xx 时会对 text() 抛错；尝试 json() 兜底。
  }
  try {
    if (typeof response.json === 'function') {
      const value = await response.json();
      return JSON.stringify(value ?? null);
    }
  } catch (err) {
    // 忽略；调用方会按无效 JSON 处理。
  }
  return '';
}

function makeFacingError(input) {
  const err = new Error(input.message);
  err.isWidgetFacing = true;
  Object.assign(err, input);
  return err;
}

function toFacingError(err, overrides = {}) {
  if (err && err.isWidgetFacing) {
    return Object.assign({}, err, overrides);
  }
  return makeFacingError({
    kind: 'unknown',
    title: '额度暂时不可用',
    message: '小组件处理数据时遇到问题，稍后会自动重试。',
    hint: '请稍候，或检查 RouterPlus 服务状态。',
    short: '暂时不可用',
    retryable: true,
    refreshMinutes: 10,
    cause: err,
    ...overrides,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 额度解析与档位推断
// ─────────────────────────────────────────────────────────────────────────────

function invalidDataError(message) {
  return makeFacingError({
    kind: 'invalid-data',
    title: '返回数据异常',
    message: '额度接口的响应缺少必要字段，稍后会自动重试。',
    hint: message,
    short: '数据异常',
    retryable: true,
    refreshMinutes: STALE_REFRESH_MINUTES,
  });
}

function parseQuotaPayload(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.accounts)) {
    throw invalidDataError('响应中没有 accounts 数组。');
  }

  for (const account of payload.accounts) {
    if (!account || typeof account !== 'object' || !Array.isArray(account.windows)) continue;
    const rawPass = account.windows.find((window) => window && window.id === 'pass');
    if (!rawPass) continue;

    const pct = Number(rawPass.usedPercent);
    if (!Number.isFinite(pct)) throw invalidDataError('pass 窗口缺少有效的 usedPercent。');

    const pass = {
      id: 'pass',
      label: typeof rawPass.label === 'string' ? rawPass.label : '',
      usedPercent: clamp(pct, 0, 100),
      resetsAt: validIsoText(rawPass.resetsAt),
      resetsAtMs: parseIsoMs(rawPass.resetsAt),
    };

    const rawFirstDay = account.windows.find((window) => window && window.id === 'pass-first-day');
    let firstDayRaw = null;
    if (rawFirstDay) {
      const firstPct = Number(rawFirstDay.usedPercent);
      if (Number.isFinite(firstPct)) {
        firstDayRaw = {
          id: 'pass-first-day',
          label: typeof rawFirstDay.label === 'string' ? rawFirstDay.label : '',
          usedPercent: clamp(firstPct, 0, 100),
          resetsAt: validIsoText(rawFirstDay.resetsAt),
          resetsAtMs: parseIsoMs(rawFirstDay.resetsAt),
        };
      }
    }

    return {
      found: true,
      accountLabel: typeof account.label === 'string' ? account.label : '',
      pass,
      firstDayRaw,
    };
  }

  return { found: false };
}

function validIsoText(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  return parseIsoMs(value) == null ? null : value;
}

function parseIsoMs(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * 从 label 中读取金额。例如：
 *   "Pass, $93 left"            → { value: 93, decimals: 0 }
 *   "Pass, $5.80 left"          → { value: 5.8, decimals: 2 }
 *   "Pass, $1,234.00 left"      → { value: 1234, decimals: 2 }
 * 也兼容 "USD 5.80" / "US$5.80" 这类极少见的写法。
 */
function parseLabelAmount(label) {
  if (typeof label !== 'string') return null;
  const match =
    label.match(/[$\uFF04]\s*([0-9][0-9,]*(?:\.[0-9]+)?)/) ||
    label.match(/(?:US\$|USD)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i);
  if (!match) return null;

  const raw = match[1];
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0;
  const value = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(value) || value < 0) return null;
  return { value, decimals };
}

function detectExplicitTier(text) {
  const value = String(text || '');
  if (/\b(?:pass\s+max|max\s+pass)\b/i.test(value)) return 'max';
  if (/\b(?:pass\s+plus|plus\s+pass)\b/i.test(value)) return 'plus';
  return null;
}

/**
 * 推断当前周期总额落在哪个档位的可能区间内。
 *
 * 关键点：usedPercent 是“向下取整到 2 位小数”的值，所以真实已用比例
 *   q ∈ [usedPercent / 100, (usedPercent + 0.01) / 100)。
 * label 中金额按显示的小数位有半个单位的四舍五入误差：
 *   integer → ±0.5，2 位小数 → ±0.005，依此类推。
 *
 * 对每个可能档位 [minUsd, maxUsd]，只要存在一个总额 T 使
 *   remaining ≈ T × (1 - q)
 * 与观察值一致，就保留该档位。只有唯一档位命中时才高置信自动识别。
 */
function inferTierCandidates({ remainingUsd, decimals, usedPercent }) {
  if (!Number.isFinite(remainingUsd) || remainingUsd < 0) {
    return { candidates: [], tPoint: null, tMin: null, tMax: null, uncertainty: null };
  }

  const p = clamp(Number(usedPercent) || 0, 0, 100);
  const uncertainty = decimals === 0 ? 0.5 : 0.5 * Math.pow(10, -decimals);
  const remainingLow = Math.max(0, remainingUsd - uncertainty);
  const remainingHigh = remainingUsd + uncertainty;

  if (p >= 99.995) {
    return {
      candidates: [],
      tPoint: p >= 100 ? null : remainingUsd / 0.00005,
      tMin: null,
      tMax: Infinity,
      uncertainty,
    };
  }

  const qLow = p / 100;
  const qHigh = Math.min(1, (p + 0.01) / 100);
  const tMin = remainingLow / (1 - qLow);
  const tMax = qHigh >= 1 ? Infinity : remainingHigh / (1 - qHigh);
  const tPoint = remainingUsd / (1 - qLow);

  const candidates = TIER_ORDER.filter((tier) => {
    const plan = PLANS[tier];
    // $0.01 容差只用于吸收浮点与百分比边界的显示误差。
    return tMax + 0.01 >= plan.minUsd && tMin - 0.01 <= plan.maxUsd;
  });

  return { candidates, tPoint, tMin, tMax, uncertainty };
}

function fallbackTierFromEstimate(estimate, tMin = null, tMax = null) {
  if (!Number.isFinite(estimate) || estimate <= 0) return null;
  // 只在总额区间紧贴已知档位边界时兜底，用于吸收整数美元显示的半单位舍入。
  // 如果数据明显落在档位之间的空档，宁可标记“待识别”，也不强行套档位。
  const low = Number.isFinite(tMin) ? tMin : estimate;
  const high = Number.isFinite(tMax) ? tMax : estimate;
  const roundingMargin = 1.5;
  for (const tier of TIER_ORDER) {
    const plan = PLANS[tier];
    if (low <= plan.maxUsd + roundingMargin && high >= plan.minUsd - roundingMargin) return tier;
  }
  return null;
}

function entitlementTolerance() {
  // tMin 已按“金额四舍五入 + 已用百分比向下取整”算出了真实总额的下界。
  // 只要这个下界严格高于基础档，就存在可证明的结转；留 1 美分吸收浮点误差。
  // 结转若小到仍与基础档总额相容，则不能从当前读数可靠判断，按基础档显示。
  return 0.01;
}

function buildSnapshot(quota, { now, tierOverride = null, cachedProfile = null }) {
  const pass = quota.pass;
  const label = pass.label || '';
  const unpaid = /renewal\s+(?:not\s+paid|unpaid)/i.test(label);
  const usedPercent = unpaid ? 100 : pass.usedPercent;
  const parsedAmount = parseLabelAmount(label);
  const explicitTier = detectExplicitTier(label);
  const sameCycleCache = cachedProfile && isSameCycle(cachedProfile, pass.resetsAtMs, now);

  let inference = { candidates: [], tPoint: null, tMin: null, tMax: null, uncertainty: null };
  if (!unpaid && parsedAmount) {
    inference = inferTierCandidates({
      remainingUsd: parsedAmount.value,
      decimals: parsedAmount.decimals,
      usedPercent,
    });
  }
  const cacheCanResolveTier =
    sameCycleCache &&
    (inference.candidates.includes(cachedProfile.tier) ||
      !parsedAmount ||
      (usedPercent >= 99.995 && Boolean(parsedAmount)));

  let tier = null;
  let tierSource = 'unknown';

  if (unpaid) {
    if (tierOverride) {
      tier = tierOverride;
      tierSource = 'override';
    } else if (explicitTier) {
      tier = explicitTier;
      tierSource = 'label';
    } else if (cachedProfile && PLANS[cachedProfile.tier]) {
      // 续费失败时通常没有当前周期金额可用于推断；沿用最近一次成功识别的档位。
      tier = cachedProfile.tier;
      tierSource = 'history';
    }
  } else if (tierOverride) {
    tier = tierOverride;
    tierSource = 'override';
  } else if (explicitTier) {
    tier = explicitTier;
    tierSource = 'label';
  } else if (inference.candidates.length === 1) {
    tier = inference.candidates[0];
    tierSource = 'inferred';
  } else if (cacheCanResolveTier) {
    // 同一周期此前已可靠识别、且当前读数因临近用尽而无信息或仍包含该档位时沿用。
    // 如果当前数据明确落到别的档位或已知区间之外，不再盲目相信缓存。
    tier = cachedProfile.tier;
    tierSource = 'cache';
  } else if (inference.candidates.length === 0 && parsedAmount && usedPercent < 100) {
    const bestEffort = fallbackTierFromEstimate(inference.tPoint, inference.tMin, inference.tMax);
    if (bestEffort) {
      tier = bestEffort;
      tierSource = 'estimate';
    }
  }

  let entitlementUsd = null;
  let isCarryover = false;
  if (tier && PLANS[tier]) {
    const plan = PLANS[tier];
    const cacheEntitlement = Number(cachedProfile && cachedProfile.entitlementUsd);
    const cachedSameTier =
      sameCycleCache &&
      cachedProfile.tier === tier &&
      Number.isFinite(cacheEntitlement) &&
      cacheEntitlement > 0;
    const reliableCurrentEstimate =
      inference.candidates.length === 1 &&
      inference.candidates[0] === tier &&
      Number.isFinite(inference.tMin) &&
      Number.isFinite(inference.tPoint);

    if (tier === 'pass') {
      // Pass 是最低档，没有可结转的旧档，因此本周期总额固定 $125。
      entitlementUsd = plan.baseUsd;
    } else if (
      reliableCurrentEstimate &&
      Number.isFinite(inference.tMin) &&
      inference.tMin > plan.baseUsd + entitlementTolerance() &&
      Number.isFinite(inference.tPoint)
    ) {
      // 当前周期的可用总额明显高于档位原价，说明包含升级结转（或账户额外额度）。
      entitlementUsd = round2(inference.tPoint);
      isCarryover = true;
    } else if (reliableCurrentEstimate) {
      // 当前读数已经足以确定本档位且总额接近基础档，采用它也能及时反映
      // 结转被撤销（例如升级付款被退回）等中途变化。
      entitlementUsd = plan.baseUsd;
    } else if (cachedSameTier) {
      entitlementUsd = round2(cacheEntitlement);
      isCarryover = entitlementUsd > plan.baseUsd + entitlementTolerance();
    } else if (
      tierSource !== 'override' &&
      inference.tMin != null &&
      Number.isFinite(inference.tMin) &&
      inference.tMin > plan.baseUsd + entitlementTolerance() &&
      Number.isFinite(inference.tPoint)
    ) {
      entitlementUsd = round2(inference.tPoint);
      isCarryover = true;
    } else {
      entitlementUsd = plan.baseUsd;
    }
  }

  let remainingUsd = null;
  let remainingUpperBound = null;
  if (unpaid) {
    remainingUsd = 0;
  } else if (usedPercent >= 100) {
    // 文档：usedPercent 为 100 当且仅当没有剩余。
    remainingUsd = 0;
  } else if (parsedAmount && parsedAmount.value > 0) {
    remainingUsd = parsedAmount.value;
  } else if (parsedAmount && parsedAmount.value === 0 && entitlementUsd != null) {
    // label 只显示到整数美元时会四舍五入成 "$0"，但 usedPercent < 100
    // 说明其实还有余额；此时用总额 × 未用比例给出更合理的估算。
    remainingUsd = entitlementUsd * (1 - usedPercent / 100);
  } else if (entitlementUsd != null) {
    remainingUsd = entitlementUsd * (1 - usedPercent / 100);
  } else if (parsedAmount && parsedAmount.value === 0) {
    // 档位未知且 label 四舍五入到 "$0"：只知道余额为正且小于半个显示单位。
    // 保留为空，界面显示 "<$0.50"（整数金额）或 "<$0.01" 这类严格上界。
    remainingUpperBound =
      parsedAmount.decimals === 0
        ? 0.5
        : round2(Math.min(0.5, 0.5 * Math.pow(10, -parsedAmount.decimals)));
  }

  if (remainingUsd != null && entitlementUsd != null) {
    // 用总额 × 未用比例作为剩余的上界，并加上 label 自身半个显示单位的舍入误差；
    // 既保留 API 返回的 "$194 left" 这类整美元显示，也避免极端情况下“剩余大于总额”。
    const labelUncertainty = parsedAmount
      ? parsedAmount.decimals === 0
        ? 0.5
        : 0.5 * Math.pow(10, -parsedAmount.decimals)
      : 0;
    const upper = Math.min(
      entitlementUsd,
      Math.max(0, entitlementUsd * (1 - usedPercent / 100) + labelUncertainty),
    );
    remainingUsd = Math.min(remainingUsd, upper);
  }
  if (remainingUsd != null) {
    remainingUsd = Math.max(0, remainingUsd);
    if (remainingUsd <= 0.004) remainingUsd = 0;
  }

  const cachedCycleResetMs = Number(cachedProfile && cachedProfile.cycleResetMs);
  const cachedFirstSeenAt = Number(cachedProfile && cachedProfile.firstSeenAt);
  const cachedUpdatedAt = Number(cachedProfile && cachedProfile.updatedAt);
  const firstSeenAt =
    cachedFirstSeenAt > 0 ? cachedFirstSeenAt : cachedUpdatedAt > 0 ? cachedUpdatedAt : now;
  const renewalSeen =
    Boolean(cachedProfile && cachedProfile.renewalSeen) ||
    Boolean(
      cachedProfile &&
      cachedCycleResetMs > 0 &&
      pass.resetsAtMs != null &&
      cachedCycleResetMs !== pass.resetsAtMs,
    );
  // “首日可用”只属于首次订阅的前 24 小时；一旦观察到新周期或超过 24 小时就不再展示。
  const firstDay = renewalSeen
    ? null
    : buildFirstDay(quota.firstDayRaw, now, tier ? PLANS[tier] : null, firstSeenAt);
  // 以接口约定为准：usedPercent < 100 时一定还有余额，不能因为 label
  // 四舍五入到 "$0" 就提前显示“已用尽”。
  const exhausted = !unpaid && usedPercent >= 100;
  const status = unpaid ? 'unpaid' : exhausted ? 'exhausted' : 'active';

  return {
    tier: tier || null,
    tierSource,
    remainingUsd: remainingUsd == null ? null : round2(remainingUsd),
    remainingUpperBound,
    usedPercent: round2(usedPercent),
    entitlementUsd: entitlementUsd == null ? null : round2(entitlementUsd),
    isCarryover,
    status,
    cycleResetMs: pass.resetsAtMs,
    resetsAt: pass.resetsAt,
    firstDay,
    firstSeenAt,
    renewalSeen,
    accountLabel: quota.accountLabel || '',
    sourceLabel: label,
    fetchedAt: now,
  };
}

function buildFirstDay(raw, now, plan, firstSeenAt = now) {
  if (!raw) return null;
  // 只在首次订阅后的 24 小时内展示“首日可用”，超时后不再依赖接口是否仍返回该窗口。
  if (now - firstSeenAt >= FIRST_DAY_WINDOW_MS) return null;
  if (raw.resetsAtMs != null) {
    if (raw.resetsAtMs <= now) return null;
    if (raw.resetsAtMs - now > FIRST_DAY_WINDOW_MS + 60 * 60 * 1000) return null;
  }

  const usedPercent = clamp(raw.usedPercent, 0, 100);
  const parsed = parseLabelAmount(raw.label);
  let remainingUsd = null;

  if (usedPercent >= 100) {
    remainingUsd = 0;
  } else if (parsed && parsed.value === 0 && plan && plan.baseUsd) {
    remainingUsd = plan.baseUsd * FIRST_DAY_SHARE * (1 - usedPercent / 100);
  } else if (parsed) {
    remainingUsd = parsed.value;
  } else if (plan && plan.baseUsd) {
    // 首日窗口初始额度为新档位的 20%（$100 → $20）；升级后的首日窗口金额
    // 以 label 为准，所以这里只在 label 没有金额时，用基础档位金额兜底。
    remainingUsd = plan.baseUsd * FIRST_DAY_SHARE * (1 - usedPercent / 100);
  }

  if (!Number.isFinite(remainingUsd)) return null;
  remainingUsd = Math.max(0, remainingUsd);
  if (remainingUsd <= 0.004) remainingUsd = 0;

  return {
    window: 'pass-first-day',
    remainingUsd: round2(remainingUsd),
    usedPercent: round2(usedPercent),
    resetAtMs: raw.resetsAtMs,
    resetAt: raw.resetsAt,
    exhausted: usedPercent >= 100,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 本地缓存（按 Key 指纹隔离，不保存原始 Key）
// ─────────────────────────────────────────────────────────────────────────────

function keyFingerprint(input) {
  let hash = 2166136261 >>> 0;
  const text = String(input);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function loadStore(ctx) {
  try {
    if (!ctx || !ctx.storage || typeof ctx.storage.getJSON !== 'function') {
      return { version: STORE_VERSION, profiles: {} };
    }
    const stored = ctx.storage.getJSON(STORE_KEY);
    if (stored && typeof stored === 'object' && stored.profiles && typeof stored.profiles === 'object') {
      return stored;
    }
  } catch (err) {
    // 缓存读取失败不影响小组件展示实时数据。
  }
  return { version: STORE_VERSION, profiles: {} };
}

function saveProfile(ctx, fingerprint, snapshot, config) {
  try {
    if (!ctx || !ctx.storage || typeof ctx.storage.setJSON !== 'function') return;
    const store = loadStore(ctx);
    store.version = STORE_VERSION;
    store.profiles = store.profiles && typeof store.profiles === 'object' ? store.profiles : {};

    store.profiles[fingerprint] = {
      tier: snapshot.tier,
      entitlementUsd: snapshot.entitlementUsd,
      cycleResetMs: snapshot.cycleResetMs,
      firstSeenAt: snapshot.firstSeenAt,
      renewalSeen: Boolean(snapshot.renewalSeen),
      updatedAt: snapshot.fetchedAt,
      refreshMinutes: config.refreshMinutes,
      last: {
        tier: snapshot.tier,
        tierSource: snapshot.tierSource,
        remainingUsd: snapshot.remainingUsd,
        remainingUpperBound: snapshot.remainingUpperBound ?? null,
        usedPercent: snapshot.usedPercent,
        entitlementUsd: snapshot.entitlementUsd,
        isCarryover: snapshot.isCarryover,
        status: snapshot.status,
        cycleResetMs: snapshot.cycleResetMs,
        resetsAt: snapshot.resetsAt,
        firstDay: snapshot.firstDay,
        firstSeenAt: snapshot.firstSeenAt,
        renewalSeen: Boolean(snapshot.renewalSeen),
        accountLabel: snapshot.accountLabel,
        fetchedAt: snapshot.fetchedAt,
      },
    };

    // 只保留最近使用的几个 Key，避免长期积累占用存储。
    const entries = Object.entries(store.profiles).sort(
      (a, b) => Number(b[1] && b[1].updatedAt) - Number(a[1] && a[1].updatedAt),
    );
    store.profiles = Object.fromEntries(entries.slice(0, MAX_PROFILES));
    ctx.storage.setJSON(STORE_KEY, store);
  } catch (err) {
    // 写入缓存失败不应让小组件变成错误状态。
  }
}

function isSameCycle(profile, resetMs, now) {
  if (!profile || !profile.tier || !PLANS[profile.tier]) return false;
  if (resetMs != null && profile.cycleResetMs != null && Number.isFinite(Number(profile.cycleResetMs))) {
    return Number(profile.cycleResetMs) === resetMs;
  }
  const updatedAt = Number(profile.updatedAt);
  return Number.isFinite(updatedAt) && updatedAt > 0 && now - updatedAt >= 0 && now - updatedAt < 36 * 86400000;
}

function isReusableSnapshot(last, now) {
  if (!last || typeof last !== 'object') return false;
  const fetchedAt = Number(last.fetchedAt);
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return false;
  const cycleResetMs = Number(last.cycleResetMs);
  if (Number.isFinite(cycleResetMs) && cycleResetMs > 0) {
    return cycleResetMs > now;
  }
  return now - fetchedAt >= 0 && now - fetchedAt < 7 * 86400000;
}

// ─────────────────────────────────────────────────────────────────────────────
// 渲染：格式化与基础组件
// ─────────────────────────────────────────────────────────────────────────────

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function formatMoney(value) {
  if (!Number.isFinite(value)) return '--';
  const fixed = Math.abs(value).toFixed(2);
  const [integer, decimals] = fixed.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${value < 0 ? '-' : ''}$${grouped}.${decimals}`;
}

function compactMoney(value) {
  if (!Number.isFinite(value)) return '--';
  if (value >= 10000) return `$${Math.round(value / 1000)}K`;
  if (value >= 1000) {
    const short = (value / 1000).toFixed(1).replace(/\.0$/, '');
    return `$${short}K`;
  }
  if (value >= 100) return `$${Math.round(value)}`;
  if (value >= 1) return `$${value.toFixed(value % 1 ? 1 : 0)}`;
  return '$0';
}

function formatPercent(value) {
  if (!Number.isFinite(value)) return '--';
  const rounded = Math.round(value * 100) / 100;
  return `${String(rounded).replace(/\.0+$/, '')}%`;
}

function formatAvailable(value, exhausted) {
  if (!Number.isFinite(value)) return '--';
  if (!exhausted && value >= 0 && value < 0.005) return '<$0.01';
  return formatMoney(value);
}

function formatBelow(value) {
  if (!Number.isFinite(value)) return '--';
  if (value < 0.01) return '<$0.01';
  return `<$${value.toFixed(2)}`;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClock(ms) {
  const date = new Date(Number(ms));
  if (!Number.isFinite(date.getTime())) return '--:--';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatDate(ms, now) {
  const date = new Date(Number(ms));
  if (!Number.isFinite(date.getTime())) return '';
  const current = new Date(Number(now));
  const sameYear = current.getFullYear() === date.getFullYear();
  const base = `${date.getMonth() + 1}月${date.getDate()}日`;
  return sameYear ? base : `${date.getFullYear()}年${base}`;
}

function formatDateTime(ms, now) {
  const date = new Date(Number(ms));
  if (!Number.isFinite(date.getTime())) return '--';
  return `${formatDate(ms, now)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function linearGradient(colors) {
  return {
    type: 'linear',
    colors,
    stops: colors.length === 2 ? [0, 1] : colors.map((_, index) => index / (colors.length - 1)),
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 1, y: 1 },
  };
}

function textNode(text, size, weight = 'regular', color = COLORS.white, options = {}) {
  return {
    type: 'text',
    text: String(text),
    font: { size, weight },
    textColor: color,
    maxLines: 1,
    ...options,
  };
}

function imageNode(symbol, color, size) {
  return {
    type: 'image',
    src: `sf-symbol:${symbol}`,
    color,
    width: size,
    height: size,
  };
}

function faviconNode(size, options = {}) {
  return {
    type: 'image',
    src: FAVICON_SRC,
    width: size,
    height: size,
    resizeMode: 'contain',
    borderRadius: options.borderRadius == null ? Math.round(size * 0.28) : options.borderRadius,
  };
}

function row(children, options = {}) {
  return {
    type: 'stack',
    direction: 'row',
    alignItems: 'center',
    ...options,
    children,
  };
}

function spacer(length) {
  return length == null ? { type: 'spacer' } : { type: 'spacer', length };
}

function chipNode(plan) {
  const label = plan.key === 'unknown' ? '档位待识别' : plan.badge;
  return {
    type: 'stack',
    direction: 'row',
    alignItems: 'center',
    padding: [4, 9, 4, 9],
    backgroundColor: plan.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.surfaceBorder,
    borderRadius: 10,
    children: [textNode(label, 10.5, 'bold', plan.accent, { maxLines: 1, minScale: 0.8 })],
  };
}

function freshnessText(snapshot, meta, now) {
  const clock = formatClock(meta.stale ? meta.staleAt || snapshot.fetchedAt || now : snapshot.fetchedAt || now);
  return meta.stale ? `离线缓存 · ${clock}` : `更新于 ${clock}`;
}

function brandHeader(plan, family, snapshot, meta, now) {
  const small = family === 'systemSmall';
  const large = family === 'systemLarge' || family === 'systemExtraLarge';

  if (small) {
    return row(
      [
        faviconNode(24, { borderRadius: 6 }),
        textNode('RouterPlus', 12, 'bold', COLORS.white, { minScale: 0.85 }),
      ],
      { gap: 3 },
    );
  }

  return row(
    [
      faviconNode(large ? 32 : 26, { borderRadius: large ? 9 : 7 }),
      textNode('RouterPlus', large ? 17 : 16, 'bold', COLORS.white, { minScale: 0.9 }),
      spacer(),
      textNode(freshnessText(snapshot, meta, now), 10.5, 'medium', meta.stale ? COLORS.warning : COLORS.tertiary, {
        maxLines: 1,
        minScale: 0.8,
      }),
      chipNode(plan),
    ],
    { gap: large ? 8 : 6 },
  );
}

/**
 * 原生 flex 进度条：左侧填充表示“剩余比例”。
 * 用两个按比例分配的弹性元素（而不是固定像素宽度），因此会自适应
 * Small / Medium / Large 以及不同屏幕宽度。
 */
function progressBar(remainingPercent, color, height = 7) {
  const remaining = clamp(Number(remainingPercent) || 0, 0, 100);
  const used = 100 - remaining;
  const children = [];

  if (remaining > 0.0001) {
    const parts = [
      {
        type: 'stack',
        flex: Math.max(remaining, 0.01),
        height,
        borderRadius: height / 2,
        backgroundColor: color,
        children: [],
      },
    ];
    if (used > 0.0001) parts.push({ type: 'spacer', flex: Math.max(used, 0.01) });
    children.push(...parts);
  } else {
    children.push({ type: 'spacer' });
  }

  return {
    type: 'stack',
    direction: 'row',
    height,
    borderRadius: height / 2,
    backgroundColor: '#FFFFFF1F',
    children,
  };
}

function totalValueText(plan, snapshot) {
  if (!plan || plan.key === 'unknown' || !Number.isFinite(snapshot.entitlementUsd)) return '--';
  const value = formatMoney(snapshot.entitlementUsd);
  return snapshot.isCarryover ? `≈ ${value}` : value;
}

function totalCaption(plan, snapshot) {
  if (!plan || plan.key === 'unknown' || !Number.isFinite(snapshot.entitlementUsd)) {
    return '总额 -- · 可设 PASS_TIER';
  }
  return `总额 ${totalValueText(plan, snapshot)}`;
}

function resetText(snapshot, now) {
  if (snapshot.cycleResetMs != null && Number.isFinite(Number(snapshot.cycleResetMs))) {
    const label = formatDate(Number(snapshot.cycleResetMs), now);
    return label ? `${label}续期` : '';
  }
  return '';
}

function resetCompactText(snapshot) {
  if (snapshot.cycleResetMs != null && Number.isFinite(Number(snapshot.cycleResetMs))) {
    const date = new Date(Number(snapshot.cycleResetMs));
    if (Number.isFinite(date.getTime())) return `${date.getMonth() + 1}/${date.getDate()}续期`;
  }
  return '';
}

function displayState(snapshot, plan, now) {
  const usedPercent = clamp(Number(snapshot.usedPercent) || 0, 0, 100);
  const remainingKnown = Number.isFinite(snapshot.remainingUsd);
  const remainingUsd = remainingKnown ? Math.max(0, Number(snapshot.remainingUsd)) : null;
  const remainingUpperBound = Number.isFinite(snapshot.remainingUpperBound)
    ? Number(snapshot.remainingUpperBound)
    : null;
  const unpaid = snapshot.status === 'unpaid';
  const exhausted = !unpaid && usedPercent >= 100;
  const status = unpaid ? 'unpaid' : exhausted ? 'exhausted' : 'active';
  const remainingPercent = clamp(100 - usedPercent, 0, 100);
  const reset = resetText(snapshot, now);

  let firstDay = null;
  const firstSeenAt = Number(snapshot.firstSeenAt);
  const firstDayExpired =
    snapshot.renewalSeen ||
    (Number.isFinite(firstSeenAt) && firstSeenAt > 0 && now - firstSeenAt >= FIRST_DAY_WINDOW_MS);
  if (!firstDayExpired && snapshot.firstDay && typeof snapshot.firstDay === 'object') {
    const fdReset = Number(snapshot.firstDay.resetAtMs);
    const active = !Number.isFinite(fdReset) || fdReset > now;
    const fdRemaining = Number(snapshot.firstDay.remainingUsd);
    if (
      active &&
      status === 'active' &&
      Number.isFinite(fdRemaining) &&
      remainingUsd != null &&
      fdRemaining < remainingUsd - 0.005
    ) {
      const fdUsed = clamp(Number(snapshot.firstDay.usedPercent) || 0, 0, 100);
      firstDay = {
        remainingUsd: Math.max(0, fdRemaining),
        usedPercent: fdUsed,
        remainingPercent: clamp(100 - fdUsed, 0, 100),
        resetAtMs: Number.isFinite(fdReset) ? fdReset : null,
        exhausted: fdUsed >= 100,
      };
    }
  }

  return {
    plan,
    usedPercent,
    remainingKnown,
    remainingUsd,
    remainingText: remainingKnown
      ? formatAvailable(remainingUsd, exhausted || unpaid)
      : !exhausted && !unpaid && remainingUpperBound != null
        ? formatBelow(remainingUpperBound)
        : '--',
    remainingUpperBound,
    remainingPercent,
    unpaid,
    exhausted,
    status,
    reset,
    firstDay,
    stale: false,
  };
}

function mainLabelText(state) {
  if (state.unpaid) return 'Pass 已暂停';
  return 'DeepSeek 余额';
}

function footerStatusText(state) {
  if (state.unpaid) return '续费未支付，额度已停用';
  if (state.exhausted) return '额度已用尽';
  return '';
}

// ─────────────────────────────────────────────────────────────────────────────
// 渲染：系统小组件
// ─────────────────────────────────────────────────────────────────────────────

function renderSnapshot(family, snapshot, meta = {}) {
  const now = Number.isFinite(meta.now) ? meta.now : Date.now();
  const plan = snapshot.tier && PLANS[snapshot.tier] ? PLANS[snapshot.tier] : PLANS.unknown;
  const state = displayState(snapshot, plan, now);
  state.stale = !!meta.stale;

  if (family === 'accessoryInline') return renderAccessoryInline(state, meta);
  if (family === 'accessoryCircular') return renderAccessoryCircular(state, meta);
  if (family === 'accessoryRectangular') return renderAccessoryRectangular(state, meta, now);
  if (family === 'systemSmall') return renderSmall(state, snapshot, meta, now);
  if (family === 'systemLarge' || family === 'systemExtraLarge') {
    return renderLarge(state, snapshot, meta, now);
  }
  return renderMedium(state, snapshot, meta, now);
}

function usageStatusText(state) {
  if (state.unpaid) return '已停用';
  return `已用 ${formatPercent(state.usedPercent)}`;
}

function renderSmall(state, snapshot, meta, now) {
  const { plan } = state;
  let statusText;
  let statusColor;
  if (state.unpaid) {
    statusText = '续费未支付';
    statusColor = COLORS.warning;
  } else if (state.exhausted) {
    statusText = '额度已用尽';
    statusColor = COLORS.warning;
  } else if (meta.stale) {
    statusText = `缓存 ${formatClock(snapshot.fetchedAt || now)}`;
    statusColor = COLORS.warning;
  } else {
    statusText = `已用 ${formatPercent(state.usedPercent)}`;
    statusColor = plan.accent;
  }

  const footerChildren = [
    textNode(statusText, 9.5, 'semibold', statusColor, { minScale: 0.8, maxLines: 1 }),
  ];
  const resetCompact = resetCompactText(snapshot);
  if (resetCompact) {
    footerChildren.push(spacer());
    footerChildren.push(
      textNode(resetCompact, 9.5, 'medium', COLORS.secondary, { minScale: 0.8 }),
    );
  }

  return {
    type: 'widget',
    url: CONSOLE_URL,
    refreshAfter: meta.refreshAfter,
    padding: 14,
    gap: 0,
    backgroundGradient: linearGradient(plan.background),
    children: [
      brandHeader(plan, 'systemSmall', snapshot, meta, now),
      { type: 'spacer', flex: 1 },
      row(
        [
          textNode(mainLabelText(state), 10, 'medium', COLORS.secondary, { minScale: 0.85 }),
          spacer(),
          textNode(plan.badge, 9.5, 'bold', plan.accent, {
            maxLines: 1,
            minScale: 0.8,
          }),
        ],
        { gap: 3 },
      ),
      { type: 'spacer', flex: 1 },
      textNode(state.remainingText, 32, 'bold', COLORS.white, { minScale: 0.6, maxLines: 1 }),
      { type: 'spacer', flex: 1 },
      progressBar(state.remainingPercent, plan.accent, 6),
      { type: 'spacer', flex: 1 },
      row(footerChildren, { gap: 3 }),
    ],
  };
}

function footerRowMedium(state, snapshot) {
  let left;
  if (state.unpaid) {
    left = textNode('续费未支付，额度已停用', 11.5, 'semibold', COLORS.warning, { minScale: 0.8 });
  } else if (state.exhausted) {
    left = textNode('额度已用尽', 11.5, 'semibold', COLORS.warning, { minScale: 0.8 });
  } else if (state.firstDay) {
    left = textNode(
      `首日可用 ${formatAvailable(state.firstDay.remainingUsd, state.firstDay.exhausted)}`,
      11.5,
      'semibold',
      state.firstDay.exhausted ? COLORS.warning : state.plan.accent,
      { minScale: 0.8 },
    );
  } else {
    left = textNode(
      totalCaption(state.plan, snapshot),
      11.5,
      'medium',
      state.plan.key === 'unknown' ? COLORS.warning : COLORS.secondary,
      { minScale: 0.8 },
    );
  }

  const children = [left];
  if (state.reset) {
    children.push(spacer());
    children.push(textNode(state.reset, 11.5, 'medium', COLORS.secondary, { minScale: 0.8 }));
  }
  return row(children, { gap: 6 });
}

function renderMedium(state, snapshot, meta, now) {
  const { plan } = state;
  const warning = state.unpaid || state.exhausted;

  return {
    type: 'widget',
    url: CONSOLE_URL,
    refreshAfter: meta.refreshAfter,
    padding: 14,
    gap: 7,
    backgroundGradient: linearGradient(plan.background),
    children: [
      brandHeader(plan, 'systemMedium', snapshot, meta, now),
      row(
        [
          textNode(mainLabelText(state), 12, 'medium', COLORS.secondary, { minScale: 0.85 }),
          spacer(),
          textNode(usageStatusText(state), 11.5, 'semibold', warning ? COLORS.warning : plan.accent, {
            minScale: 0.8,
          }),
        ],
        { gap: 5 },
      ),
      textNode(state.remainingText, 40, 'bold', COLORS.white, { minScale: 0.65, maxLines: 1 }),
      progressBar(state.remainingPercent, plan.accent, 7),
      footerRowMedium(state, snapshot),
    ],
  };
}

function firstDayPanel(state, now) {
  const fd = state.firstDay;
  if (!fd) return null;
  const accent = fd.exhausted ? COLORS.warning : state.plan.accent;
  const accentSoft = fd.exhausted ? COLORS.warningSoft : state.plan.accentSoft;
  const resetLabel = fd.resetAtMs ? `24 小时窗口 · 于 ${formatDateTime(fd.resetAtMs, now)} 重置` : '24 小时首日窗口';

  return {
    type: 'stack',
    direction: 'column',
    alignItems: 'start',
    gap: 7,
    padding: [12, 14, 12, 14],
    backgroundColor: accentSoft,
    borderWidth: 1,
    borderColor: COLORS.surfaceBorder,
    borderRadius: 16,
    children: [
      textNode(`首日额度 · 还可 ${formatAvailable(fd.remainingUsd, fd.exhausted)}`, 12.5, 'semibold', accent, {
        minScale: 0.85,
        maxLines: 1,
      }),
      progressBar(fd.remainingPercent, accent, 5),
      textNode(resetLabel, 10.5, 'medium', COLORS.secondary, { minScale: 0.85 }),
    ],
  };
}

function largeTotalText(plan, snapshot) {
  if (!plan || plan.key === 'unknown' || !Number.isFinite(snapshot.entitlementUsd)) return '本月总额 --';
  if (snapshot.isCarryover) return `本月总额 · 含结转  ${totalValueText(plan, snapshot)}`;
  return `本月总额 ${totalValueText(plan, snapshot)}`;
}

function renderLarge(state, snapshot, meta, now) {
  const { plan } = state;
  const warning = state.unpaid || state.exhausted;
  const children = [
    brandHeader(plan, 'systemLarge', snapshot, meta, now),
    row(
      [
        textNode(mainLabelText(state), 12.5, 'medium', COLORS.secondary, { minScale: 0.85 }),
        spacer(),
        textNode(usageStatusText(state), 11.5, 'semibold', warning ? COLORS.warning : plan.accent, {
          minScale: 0.8,
        }),
      ],
      { gap: 6 },
    ),
    textNode(state.remainingText, 50, 'bold', COLORS.white, { minScale: 0.6, maxLines: 1 }),
    progressBar(state.remainingPercent, plan.accent, 8),
    row(
      [
        textNode(largeTotalText(plan, snapshot), 12, 'medium', plan.key === 'unknown' ? COLORS.warning : COLORS.secondary, {
          minScale: 0.8,
          maxLines: 1,
        }),
        spacer(),
        textNode(state.reset || '续期 --', 12, 'medium', COLORS.secondary, { minScale: 0.8 }),
      ],
      { gap: 6 },
    ),
  ];

  const panel = firstDayPanel(state, now);
  if (panel) children.push(panel);

  children.push({ type: 'spacer', flex: 1 });

  const footerLeft =
    plan.key === 'unknown'
      ? '可设 PASS_TIER 指定档位'
      : snapshot.accountLabel
        ? `账户 · ${truncate(snapshot.accountLabel, 30)}`
        : 'DeepSeek 余额';
  children.push(
    row(
      [
        textNode(footerLeft, 10.5, 'medium', plan.key === 'unknown' ? COLORS.warning : COLORS.tertiary, {
          minScale: 0.8,
          maxLines: 1,
        }),
        spacer(),
        textNode('按 DeepSeek 峰时价折算', 10.5, 'medium', COLORS.tertiary, { minScale: 0.8 }),
      ],
      { gap: 6 },
    ),
  );

  return {
    type: 'widget',
    url: CONSOLE_URL,
    refreshAfter: meta.refreshAfter,
    padding: 18,
    gap: 9,
    backgroundGradient: linearGradient(plan.background),
    children,
  };
}

function truncate(text, maxLength) {
  const value = String(text);
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 渲染：锁屏 / 桌面 accessory 小组件
// ─────────────────────────────────────────────────────────────────────────────

function renderAccessoryInline(state, meta) {
  let value;
  if (state.unpaid) value = `${state.plan.shortBadge} · 已停用`;
  else if (state.exhausted) value = `${state.plan.shortBadge} · 已用尽`;
  else value = `${state.plan.shortBadge} · 余额 ${state.remainingText}`;
  return {
    type: 'widget',
    refreshAfter: meta.refreshAfter,
    children: [textNode(value, 13, 'semibold', COLORS.white, { maxLines: 1, minScale: 0.75 })],
  };
}

function renderAccessoryCircular(state, meta) {
  const amount = state.remainingKnown ? compactMoney(state.remainingUsd) : '--';
  const planLabel = state.plan.key === 'unknown' ? 'Pass' : state.plan.shortBadge;
  const status = state.unpaid
    ? '已停用'
    : state.exhausted
      ? '已用尽'
      : `剩 ${Math.round(state.remainingPercent)}%`;
  return {
    type: 'widget',
    refreshAfter: meta.refreshAfter,
    padding: 4,
    children: [
      { type: 'spacer' },
      textNode('余额', 9.5, 'semibold', state.plan.accent, { textAlign: 'center', maxLines: 1, minScale: 0.75 }),
      textNode(amount, 18, 'bold', COLORS.white, { textAlign: 'center', maxLines: 1, minScale: 0.55 }),
      textNode(`${planLabel} · ${status}`, 9.5, 'medium', COLORS.secondary, {
        textAlign: 'center',
        maxLines: 1,
        minScale: 0.65,
      }),
      { type: 'spacer' },
    ],
  };
}

function renderAccessoryRectangular(state, meta, now) {
  const title =
    state.plan.key === 'unknown' ? 'RouterPlus Pass' : state.plan.longName;
  const amountLine = state.unpaid
    ? '额度已暂停 · 续费未支付'
    : state.exhausted
      ? '余额 $0.00 · 已用尽'
      : `余额 ${state.remainingText}`;
  let detail = `已用 ${formatPercent(state.usedPercent)}`;
  if (state.firstDay && !state.exhausted && !state.unpaid) {
    detail = `首日可用 ${formatAvailable(state.firstDay.remainingUsd, state.firstDay.exhausted)}`;
  } else if (state.reset) {
    detail += ` · ${state.reset}`;
  }

  return {
    type: 'widget',
    refreshAfter: meta.refreshAfter,
    padding: [5, 8, 5, 8],
    gap: 2,
    children: [
      textNode(title, 12.5, 'semibold', state.plan.accent, { maxLines: 1, minScale: 0.75 }),
      textNode(amountLine, 17, 'bold', COLORS.white, { maxLines: 1, minScale: 0.65 }),
      textNode(detail, 11, 'medium', COLORS.secondary, { maxLines: 1, minScale: 0.75 }),
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 渲染：错误与提示
// ─────────────────────────────────────────────────────────────────────────────

function renderError(family, error, refreshAfter) {
  return renderNotice(family, {
    title: error.title || '额度暂时不可用',
    message: error.message || '请稍后重试。',
    hint: error.hint || '',
    short: error.short || '暂时不可用',
    symbol: error.kind === 'missing-key' || error.kind === 'management-key' ? 'key.fill' : 'exclamationmark.triangle.fill',
    refreshAfter,
  });
}

function renderNotice(family, notice) {
  if (family === 'accessoryInline') {
    return {
      type: 'widget',
      refreshAfter: notice.refreshAfter,
      children: [textNode(`RouterPlus · ${notice.short || notice.title}`, 13, 'semibold', COLORS.white, {
        maxLines: 1,
        minScale: 0.7,
      })],
    };
  }
  if (family === 'accessoryCircular') {
    return {
      type: 'widget',
      refreshAfter: notice.refreshAfter,
      padding: 4,
      children: [
        { type: 'spacer' },
        textNode('!', 22, 'bold', COLORS.warning, { textAlign: 'center' }),
        textNode(truncate(notice.short || '不可用', 6), 9.5, 'medium', COLORS.white, {
          textAlign: 'center',
          maxLines: 1,
          minScale: 0.6,
        }),
        { type: 'spacer' },
      ],
    };
  }
  if (family === 'accessoryRectangular') {
    return {
      type: 'widget',
      refreshAfter: notice.refreshAfter,
      padding: 0,
      gap: 2,
      children: [
        textNode('RouterPlus Pass', 12.5, 'semibold', COLORS.warning, { maxLines: 1, minScale: 0.75 }),
        textNode(notice.title, 16, 'bold', COLORS.white, { maxLines: 1, minScale: 0.7 }),
        textNode(notice.short || notice.hint || '请打开设置', 11, 'medium', COLORS.secondary, {
          maxLines: 1,
          minScale: 0.75,
        }),
      ],
    };
  }

  const small = family === 'systemSmall';
  const large = family === 'systemLarge' || family === 'systemExtraLarge';
  const symbol = notice.symbol || 'exclamationmark.triangle.fill';
  const medium = !small && !large;
  const accent = COLORS.warning;
  const markSize = large ? 32 : 26;

  const children = [
    row(
      [
        faviconNode(markSize, { borderRadius: large ? 9 : 7 }),
        textNode('RouterPlus', small ? 12.5 : large ? 17 : 16, 'bold', COLORS.white, { minScale: 0.9 }),
        spacer(),
        imageNode(symbol, accent, small ? 15 : 18),
      ],
      { gap: large ? 8 : 6 },
    ),
    textNode(notice.title, small ? 22 : large ? 27 : 25, 'bold', COLORS.white, {
      maxLines: 2,
      minScale: small ? 0.75 : 0.8,
    }),
    textNode(notice.message, small ? 12 : 13.5, 'regular', COLORS.secondary, {
      maxLines: small ? 4 : 3,
      minScale: 0.82,
    }),
    ...(notice.hint
      ? [
          textNode(notice.hint, small ? 10.5 : 11.5, 'medium', accent, {
            maxLines: small ? 3 : 2,
            minScale: 0.78,
          }),
        ]
      : []),
  ];

  return {
    type: 'widget',
    url: CONSOLE_URL,
    refreshAfter: notice.refreshAfter,
    padding: small ? 15 : medium ? 16 : 18,
    gap: small ? 8 : large ? 10 : 9,
    backgroundGradient: ERROR_BACKGROUND,
    children,
  };
}

// 导出内部函数供 Node 测试使用；Egern 只会调用 default export。
export {
  PLANS,
  FAVICON_SRC,
  API_URL,
  STORE_KEY,
  normalizeFamily,
  parseLabelAmount,
  detectExplicitTier,
  parseTierOverride,
  inferTierCandidates,
  inferTierCandidates as inferTier,
  buildSnapshot,
  parseQuotaPayload,
  renderSnapshot,
  renderError,
  renderNotice,
  formatMoney,
  formatPercent,
  formatDate,
  progressBar,
  keyFingerprint,
  isReusableSnapshot,
};
