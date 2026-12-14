// D1-backed edition pricing and access duration. The values in pricing.js remain
// the compiled defaults and the fallback for databases created before this
// feature shipped.
import { EDITION_SKU, NGN_PRICE_KOBO, USD_PRICE_CENTS } from './pricing.js';

const NGN_KEY = 'price_ngn_minor';
const USD_KEY = 'price_usd_minor';
const ACCESS_KEY = 'access_duration_days';
const TRANSFER_FREE_KEY = 'transfer_free_days';
const PROMOTION_NAME_KEY = 'promotion_name';
const PROMOTION_PERCENT_KEY = 'promotion_percent';
const PROMOTION_ENDS_AT_KEY = 'promotion_ends_at';
export const DEFAULT_TRANSFER_FREE_DAYS = 3;
export const MAX_TRANSFER_FREE_DAYS = 3650;
export const DEFAULT_ACCESS_DAYS = 365;
export const MAX_ACCESS_DAYS = 3650;
export const MAX_PROMOTION_NAME_LENGTH = 80;
export const MAX_PROMOTION_PERCENT = 99;
const ensured = new WeakSet();

function formatMoney(minor, currency) {
  const digits = currency === 'USD' ? 2 : 0;
  const text = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 100);
  return `${currency === 'USD' ? '$' : '₦'}${text}`;
}

function price(currency, minor) {
  return {
    currency,
    amount: minor / 100,
    minor,
    formatted: formatMoney(minor, currency),
  };
}

function promotionFromValues(values) {
  const name = String(values.get(PROMOTION_NAME_KEY) || '').trim().slice(0, MAX_PROMOTION_NAME_LENGTH);
  const percent = Number(values.get(PROMOTION_PERCENT_KEY));
  const endsAt = String(values.get(PROMOTION_ENDS_AT_KEY) || '').trim();
  const validPercent = Number.isInteger(percent) && percent >= 1 && percent <= MAX_PROMOTION_PERCENT;
  const validDate = Boolean(endsAt) && Number.isFinite(Date.parse(endsAt));
  return {
    name,
    percent: validPercent ? percent : 0,
    endsAt: validDate ? new Date(endsAt).toISOString() : '',
    active: Boolean(name && validPercent && validDate && Date.parse(endsAt) > Date.now()),
  };
}

export function discountedMinor(minor, percent) {
  const value = Number(percent);
  if (!Number.isSafeInteger(minor) || minor < 1 || !Number.isInteger(value) || value < 0 || value > MAX_PROMOTION_PERCENT) return minor;
  return Math.max(1, Math.round(minor * (100 - value) / 100));
}

export function applyPromotion(pricing, now = Date.now()) {
  const promotion = pricing?.promotion || {};
  const active = Boolean(promotion.active && promotion.name && Number.isInteger(promotion.percent) && promotion.percent > 0 && Date.parse(promotion.endsAt) > now);
  if (!active) return { ...pricing, promotion: { ...promotion, active: false }, sale: null };
  return {
    ...pricing,
    promotion: { ...promotion, active: true },
    sale: {
      NGN: price('NGN', discountedMinor(pricing.NGN.minor, promotion.percent)),
      USD: price('USD', discountedMinor(pricing.USD.minor, promotion.percent)),
    },
  };
}

export function defaultPricing() {
  return {
    NGN: price('NGN', NGN_PRICE_KOBO),
    USD: price('USD', USD_PRICE_CENTS),
    sku: EDITION_SKU,
    accessDays: DEFAULT_ACCESS_DAYS,
    transferFreeDays: DEFAULT_TRANSFER_FREE_DAYS,
    promotion: { name: '', percent: 0, endsAt: '', active: false },
    sale: null,
  };
}

export async function ensurePricing(env) {
  if (!env?.OBI_DB || ensured.has(env.OBI_DB)) return;
  await env.OBI_DB.prepare(
    'CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT)',
  ).bind().run();
  ensured.add(env.OBI_DB);
}

function validMinor(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

export function validAccessDays(value, fallback = DEFAULT_ACCESS_DAYS) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= MAX_ACCESS_DAYS
    ? number
    : fallback;
}

/** Access window in days. Used when a purchase is granted. */
export async function getAccessDays(env) {
  if (!env?.OBI_DB) return DEFAULT_ACCESS_DAYS;
  await ensurePricing(env);
  const row = await env.OBI_DB.prepare('SELECT value FROM site_settings WHERE key=?')
    .bind(ACCESS_KEY)
    .first()
    .catch(() => null);
  return validAccessDays(row?.value, DEFAULT_ACCESS_DAYS);
}

export function validTransferFreeDays(value, fallback = DEFAULT_TRANSFER_FREE_DAYS) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= MAX_TRANSFER_FREE_DAYS ? number : fallback;
}

export async function getTransferFreeDays(env) {
  if (!env?.OBI_DB) return DEFAULT_TRANSFER_FREE_DAYS;
  await ensurePricing(env);
  const row = await env.OBI_DB.prepare('SELECT value FROM site_settings WHERE key=?').bind(TRANSFER_FREE_KEY).first();
  return validTransferFreeDays(row?.value);
}

/** ISO timestamp `days` after `from` (defaults to now). */
export function accessExpiry(days, from = new Date()) {
  return new Date(from.getTime() + validAccessDays(days) * 86400000).toISOString();
}

export async function getPricing(env) {
  if (!env?.OBI_DB) return defaultPricing();
  await ensurePricing(env);
  const result = await env.OBI_DB.prepare(
    'SELECT key,value FROM site_settings WHERE key IN (?,?,?,?,?,?,?)',
  ).bind(NGN_KEY, USD_KEY, ACCESS_KEY, TRANSFER_FREE_KEY, PROMOTION_NAME_KEY, PROMOTION_PERCENT_KEY, PROMOTION_ENDS_AT_KEY).all();
  const values = new Map((result.results || []).map((row) => [row.key, row.value]));
  const defaults = defaultPricing();
  return applyPromotion({
    NGN: price('NGN', validMinor(values.get(NGN_KEY), defaults.NGN.minor)),
    USD: price('USD', validMinor(values.get(USD_KEY), defaults.USD.minor)),
    sku: EDITION_SKU,
    accessDays: validAccessDays(values.get(ACCESS_KEY), DEFAULT_ACCESS_DAYS),
    transferFreeDays: validTransferFreeDays(values.get(TRANSFER_FREE_KEY)),
    promotion: promotionFromValues(values),
  });
}

export function validatePricing(body) {
  const ngn = Number(body?.ngn);
  const usd = Number(body?.usd);
  if (!Number.isInteger(ngn) || ngn < 1 || ngn > 1000000) {
    return { ok: false, error: 'Enter a whole Naira price between ₦1 and ₦1,000,000.' };
  }
  const usdMinor = Math.round(usd * 100);
  if (!Number.isFinite(usd) || usd < 0.01 || usd > 10000 || Math.abs(usd * 100 - usdMinor) > 1e-6) {
    return { ok: false, error: 'Enter a Dollar price between $0.01 and $10,000 with at most two decimals.' };
  }
  const hasAccessDays = body?.accessDays !== undefined && body?.accessDays !== null && body?.accessDays !== '';
  const accessDays = hasAccessDays ? Number(body.accessDays) : DEFAULT_ACCESS_DAYS;
  if (!Number.isInteger(accessDays) || accessDays < 1 || accessDays > MAX_ACCESS_DAYS) {
    return { ok: false, error: `Enter a whole access duration between 1 and ${MAX_ACCESS_DAYS} days.` };
  }
  const hasTransferFreeDays = body?.transferFreeDays !== undefined;
  const transferFreeDays = hasTransferFreeDays ? validTransferFreeDays(body.transferFreeDays, null) : DEFAULT_TRANSFER_FREE_DAYS;
  if (transferFreeDays === null) return { ok: false, error: 'Enter a whole free transfer period between 0 and 3650 days.' };
  const promotionName = typeof body?.promotionName === 'string' ? body.promotionName.trim().slice(0, MAX_PROMOTION_NAME_LENGTH) : '';
  const discountPercent = body?.discountPercent === undefined || body.discountPercent === '' ? 0 : Number(body.discountPercent);
  const promotionEndsAt = typeof body?.promotionEndsAt === 'string' ? body.promotionEndsAt.trim() : '';
  const hasPromotion = Boolean(promotionName || discountPercent || promotionEndsAt);
  if (hasPromotion) {
    if (!promotionName) return { ok: false, error: 'Enter a name for the promotion.' };
    if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > MAX_PROMOTION_PERCENT) return { ok: false, error: `Enter a discount percentage from 1 to ${MAX_PROMOTION_PERCENT}.` };
    if (!promotionEndsAt || !Number.isFinite(Date.parse(promotionEndsAt))) return { ok: false, error: 'Choose a valid promotion end date and time.' };
  }
  return { ok: true, ngnMinor: ngn * 100, usdMinor, accessDays, hasAccessDays, transferFreeDays, hasTransferFreeDays, promotionName, discountPercent: hasPromotion ? discountPercent : 0, promotionEndsAt: hasPromotion ? new Date(promotionEndsAt).toISOString() : '', hasPromotion };
}

export async function savePricing(env, parsed, updatedBy = '') {
  await ensurePricing(env);
  const now = new Date().toISOString();
  const upsert = 'INSERT INTO site_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by';
  const statements = [
    env.OBI_DB.prepare(upsert).bind(NGN_KEY, String(parsed.ngnMinor), now, updatedBy),
    env.OBI_DB.prepare(upsert).bind(USD_KEY, String(parsed.usdMinor), now, updatedBy),
  ];
  if (parsed.hasAccessDays !== false && Number.isInteger(parsed.accessDays)) {
    statements.push(
      env.OBI_DB.prepare(upsert).bind(ACCESS_KEY, String(parsed.accessDays), now, updatedBy),
    );
  }
  if (parsed.hasTransferFreeDays) statements.push(env.OBI_DB.prepare(upsert).bind(TRANSFER_FREE_KEY, String(parsed.transferFreeDays), now, updatedBy));
  statements.push(
    env.OBI_DB.prepare(upsert).bind(PROMOTION_NAME_KEY, parsed.hasPromotion ? parsed.promotionName : '', now, updatedBy),
    env.OBI_DB.prepare(upsert).bind(PROMOTION_PERCENT_KEY, parsed.hasPromotion ? String(parsed.discountPercent) : '0', now, updatedBy),
    env.OBI_DB.prepare(upsert).bind(PROMOTION_ENDS_AT_KEY, parsed.hasPromotion ? parsed.promotionEndsAt : '', now, updatedBy),
  );
  await env.OBI_DB.batch(statements);
  return getPricing(env);
}
