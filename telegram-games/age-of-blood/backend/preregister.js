/**
 * Beta preregistration — validation, KV/file storage, Resend notification.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const storage = require('./storage');

const PREREG_EMAIL_PREFIX = 'aob:prereg:email:';
const PREREG_TG_PREFIX = 'aob:prereg:tg:';
const PREREG_ENTRY_PREFIX = 'aob:prereg:entry:';
const LOCAL_PREREG_FILE = path.join(__dirname, 'prereg-data.json');

const EMAIL_MAX = 254;
const TELEGRAM_MAX = 32;
const SOURCE_MAX = 64;
const LANG_MAX = 10;

const EMAIL_RE = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const TELEGRAM_RE = /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/;
const HTML_RE = /<[^>]*>|javascript:|on\w+\s*=/i;
const URL_RE = /(?:https?:\/\/|t\.me\/|telegram\.me\/|\.com\b|\.ru\b|\.org\b)/i;

const LANG_LABELS = { ru: 'RU', en: 'EN', zh: 'ZH' };

const SUCCESS_MESSAGE = 'Заявка принята. Мы свяжемся с вами, если вы будете выбраны для участия в бета-тесте.';

function getRedis() {
  if (!storage.useKv) return null;
  try {
    const { Redis } = require('@upstash/redis');
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    if (url && token) return new Redis({ url, token });
  } catch { /* ignore */ }
  return null;
}

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, '').trim();
}

function normalizeEmail(raw) {
  const email = stripHtml(raw).toLowerCase().replace(/\s+/g, '');
  if (!email) return null;
  if (email.length > EMAIL_MAX) return { error: 'Email слишком длинный' };
  if (HTML_RE.test(email)) return { error: 'Некорректный email' };
  if (!EMAIL_RE.test(email)) return { error: 'Некорректный email' };
  return { value: email };
}

function normalizeTelegram(raw) {
  let tg = stripHtml(raw).trim();
  if (!tg) return null;
  if (tg.startsWith('@')) tg = tg.slice(1);
  tg = tg.replace(/\s+/g, '');
  if (HTML_RE.test(tg) || URL_RE.test(tg)) return { error: 'Некорректный Telegram username' };
  if (tg.length > TELEGRAM_MAX) return { error: 'Telegram username слишком длинный' };
  if (!TELEGRAM_RE.test(tg)) {
    return { error: 'Укажите корректный Telegram (@username, 5–32 символа)' };
  }
  return { value: `@${tg.toLowerCase()}` };
}

function normalizeLanguage(raw) {
  const lang = stripHtml(raw).toLowerCase().slice(0, LANG_MAX) || 'ru';
  if (HTML_RE.test(lang)) return 'ru';
  return lang;
}

function normalizeSource(raw) {
  const source = stripHtml(raw).slice(0, SOURCE_MAX) || 'age-of-blood-landing';
  if (HTML_RE.test(source)) return 'age-of-blood-landing';
  return source.replace(/[^\w.-]/g, '').slice(0, SOURCE_MAX) || 'age-of-blood-landing';
}

function validatePreregisterInput(body = {}) {
  if (body.website || body._hp || body.company) {
    return { honeypot: true };
  }
  if (!body.consent) {
    return { error: 'Необходимо согласие на обработку данных' };
  }

  const emailResult = body.email ? normalizeEmail(body.email) : null;
  if (emailResult?.error) return { error: emailResult.error };

  const tgResult = body.telegram ? normalizeTelegram(body.telegram) : null;
  if (tgResult?.error) return { error: tgResult.error };

  const email = emailResult?.value || null;
  const telegram = tgResult?.value || null;

  if (!email && !telegram) {
    return { error: 'Укажите email или Telegram' };
  }

  return {
    data: {
      email,
      telegram,
      language: normalizeLanguage(body.language),
      source: normalizeSource(body.source),
    },
  };
}

function loadLocalStore() {
  try {
    if (fs.existsSync(LOCAL_PREREG_FILE)) {
      return JSON.parse(fs.readFileSync(LOCAL_PREREG_FILE, 'utf8'));
    }
  } catch { /* ignore */ }
  return { byEmail: {}, byTelegram: {}, entries: {} };
}

function saveLocalStore(store) {
  fs.writeFileSync(LOCAL_PREREG_FILE, JSON.stringify(store, null, 2), 'utf8');
}

async function findExisting(email, telegram) {
  const redis = getRedis();
  if (redis) {
    const keys = [];
    if (email) keys.push([PREREG_EMAIL_PREFIX + email, 'email']);
    if (telegram) keys.push([PREREG_TG_PREFIX + telegram, 'telegram']);
    for (const [key] of keys) {
      const id = await redis.get(key);
      if (id) {
        const entry = await redis.get(PREREG_ENTRY_PREFIX + id);
        return typeof entry === 'string' ? JSON.parse(entry) : entry;
      }
    }
    return null;
  }

  const store = loadLocalStore();
  if (email && store.byEmail[email]) {
    return store.entries[store.byEmail[email]] || null;
  }
  if (telegram && store.byTelegram[telegram]) {
    return store.entries[store.byTelegram[telegram]] || null;
  }
  return null;
}

async function saveEntry(entry) {
  const redis = getRedis();
  if (redis) {
    const payload = JSON.stringify(entry);
    const ops = [redis.set(PREREG_ENTRY_PREFIX + entry.id, payload)];
    if (entry.email) ops.push(redis.set(PREREG_EMAIL_PREFIX + entry.email, entry.id));
    if (entry.telegram) ops.push(redis.set(PREREG_TG_PREFIX + entry.telegram, entry.id));
    await Promise.all(ops);
    return { ok: true, mode: 'kv' };
  }

  const store = loadLocalStore();
  store.entries[entry.id] = entry;
  if (entry.email) store.byEmail[entry.email] = entry.id;
  if (entry.telegram) store.byTelegram[entry.telegram] = entry.id;
  saveLocalStore(store);
  return { ok: true, mode: 'file' };
}

async function getEntryById(id) {
  const safeId = String(id || '').trim();
  if (!safeId) return null;
  const redis = getRedis();
  if (redis) {
    const entry = await redis.get(PREREG_ENTRY_PREFIX + safeId);
    return entry ? (typeof entry === 'string' ? JSON.parse(entry) : entry) : null;
  }
  return loadLocalStore().entries[safeId] || null;
}

function newEntryId() {
  return `prereg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function formatAdminEmail(entry) {
  const lang = LANG_LABELS[entry.language] || entry.language.toUpperCase();
  const date = new Date(entry.createdAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
  return {
    subject: 'Новая заявка на бета-тест Age of Blood',
    text: [
      '🩸 Новая заявка Age of Blood',
      '',
      `Email: ${entry.email || 'Не указан'}`,
      `Telegram: ${entry.telegram || 'Не указан'}`,
      `Язык: ${lang}`,
      'Источник: Landing',
      `Дата: ${date}`,
    ].join('\n'),
  };
}

async function sendAdminNotification(entry) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.PREREG_ADMIN_EMAIL;
  const from = process.env.PREREG_FROM_EMAIL;
  if (!apiKey || !to || !from) {
    return { ok: false, skipped: true, reason: 'email_not_configured' };
  }

  const { subject, text } = formatAdminEmail(entry);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('[preregister] Resend error:', res.status, errText.slice(0, 200));
      return { ok: false, reason: 'resend_failed' };
    }
    return { ok: true };
  } catch (e) {
    console.error('[preregister] Resend exception:', e.message);
    return { ok: false, reason: 'resend_exception' };
  }
}

const ipBuckets = new Map();

function checkIpRateLimit(ip, { windowMs = 60_000, max = 5 } = {}) {
  const key = ip || 'unknown';
  const now = Date.now();
  let entry = ipBuckets.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    entry = { windowStart: now, count: 0 };
    ipBuckets.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > max) {
    return { ok: false, retryAfterMs: Math.max(1000, windowMs - (now - entry.windowStart)) };
  }
  return { ok: true };
}

async function processPreregister(body, { ip } = {}) {
  const rate = checkIpRateLimit(ip);
  if (!rate.ok) {
    return { status: 429, body: { error: 'Слишком много запросов. Попробуйте позже.' } };
  }

  const validated = validatePreregisterInput(body);
  if (validated.honeypot) {
    return {
      status: 200,
      body: {
        ok: true,
        message: SUCCESS_MESSAGE,
      },
    };
  }
  if (validated.error) {
    return { status: 400, body: { error: validated.error } };
  }

  const { email, telegram, language, source } = validated.data;
  const existing = await findExisting(email, telegram);
  if (existing) {
    return {
      status: 200,
      body: {
        ok: true,
        alreadyRegistered: true,
        message: 'Вы уже находитесь в списке ожидания.',
      },
    };
  }

  const entry = {
    id: newEntryId(),
    email,
    telegram,
    language,
    source,
    status: 'waiting',
    createdAt: new Date().toISOString(),
    ip: ip ? crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16) : null,
  };

  await saveEntry(entry);

  const mail = await sendAdminNotification(entry);
  if (!mail.ok && !mail.skipped) {
    console.warn('[preregister] Saved but email failed:', entry.id, mail.reason);
  }

  return {
    status: 200,
    body: {
      ok: true,
      message: SUCCESS_MESSAGE,
    },
  };
}

module.exports = {
  SUCCESS_MESSAGE,
  validatePreregisterInput,
  normalizeEmail,
  normalizeTelegram,
  processPreregister,
  formatAdminEmail,
  sendAdminNotification,
  findExisting,
  getEntryById,
  saveEntry,
  checkIpRateLimit,
};
