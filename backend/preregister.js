/**
 * Beta preregistration — validation, KV/file storage, Resend notifications.
 * Two separate Resend sends per registration: user invite + admin alert.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const storage = require('./storage');

const PREREG_EMAIL_PREFIX = 'aob:prereg:email:';
const PREREG_TG_PREFIX = 'aob:prereg:tg:';
const PREREG_ENTRY_PREFIX = 'aob:prereg:entry:';
const LOCAL_PREREG_FILE = path.join(__dirname, 'prereg-data.json');
const RESEND_API_URL = 'https://api.resend.com/emails';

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

function getPreregEnv() {
  return {
    apiKey: (process.env.RESEND_API_KEY || '').trim(),
    fromEmail: (process.env.PREREG_FROM_EMAIL || '').trim(),
    adminEmail: (process.env.PREREG_ADMIN_EMAIL || '').trim(),
    gameUrl: (process.env.PREREG_GAME_URL || 'https://ageofblood.net').trim(),
  };
}

// Безопасная сводка готовности почтовой доставки — только булевы флаги и домен
// отправителя, без ключей и адресов. Нужна, чтобы в /api/health сразу видеть,
// почему инвайты не уходят (нет ключа Resend / нет FROM / домен не тот).
function getPreregReadiness() {
  const { apiKey, fromEmail, adminEmail } = getPreregEnv();
  const fromDomain = fromEmail.includes('@') ? fromEmail.split('@')[1] : null;
  return {
    resendConfigured: !!apiKey,
    fromEmailConfigured: !!fromEmail,
    adminEmailConfigured: !!adminEmail,
    fromDomain,                                   // домен отправителя — должен быть верифицирован в Resend
    ready: !!(apiKey && fromEmail),               // минимум для отправки инвайта игроку
  };
}

function maskEmailForLog(email) {
  if (!email || !email.includes('@')) return null;
  const [local, domain] = email.split('@');
  if (!local || !domain) return null;
  const hint = local.length <= 2
    ? `${local[0] || '*'}***`
    : `${local.slice(0, 2)}***${local.slice(-2)}`;
  return `${hint}@${domain}`;
}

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

function newEntryId() {
  return `prereg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function generateInviteCode() {
  return `AOB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function ensureInviteCode(entry) {
  if (entry.inviteCode) return entry.inviteCode;
  entry.inviteCode = generateInviteCode();
  return entry.inviteCode;
}

function formatUserEmail(entry, gameUrl) {
  const inviteCode = entry.inviteCode || '';
  const subject = 'Age of Blood — ваш пропуск в бета-тест';
  const text = [
    '🩸 Age of Blood',
    '',
    'Спасибо за заявку на закрытый бета-тест!',
    '',
    `Ваш invite-код: ${inviteCode}`,
    `Ссылка на игру: ${gameUrl}`,
    '',
    'Сохраните код — он может понадобиться при входе.',
    '',
    '— Команда Age of Blood',
  ].join('\n');
  const html = [
    '<p>🩸 <strong>Age of Blood</strong></p>',
    '<p>Спасибо за заявку на закрытый бета-тест!</p>',
    `<p><strong>Ваш invite-код:</strong> <code>${inviteCode}</code></p>`,
    `<p><a href="${gameUrl}">Перейти к игре</a></p>`,
    '<p>Сохраните код — он может понадобиться при входе.</p>',
    '<p>— Команда Age of Blood</p>',
  ].join('');
  return { subject, text, html };
}

function formatAdminEmail(entry) {
  const lang = LANG_LABELS[entry.language] || entry.language.toUpperCase();
  const date = new Date(entry.createdAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
  return {
    subject: 'Новая заявка на бета-тест Age of Blood',
    text: [
      '🩸 Новая заявка Age of Blood',
      '',
      `ID: ${entry.id}`,
      `Invite-код: ${entry.inviteCode || '—'}`,
      `Email: ${entry.email || 'Не указан'}`,
      `Telegram: ${entry.telegram || 'Не указан'}`,
      `Язык: ${lang}`,
      `Источник: ${entry.source || 'Landing'}`,
      `Дата: ${date}`,
    ].join('\n'),
  };
}

async function sendResendEmail({ to, subject, text, html }) {
  const { apiKey, fromEmail } = getPreregEnv();
  if (!apiKey || !fromEmail || !to) {
    return {
      sent: false,
      skipped: true,
      reason: 'email_not_configured',
      statusCode: null,
      errorMessage: !apiKey ? 'missing_resend_api_key' : !fromEmail ? 'missing_from_email' : 'missing_to_email',
    };
  }

  try {
    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [to],
        subject,
        text,
        ...(html ? { html } : {}),
      }),
    });

    let payload = {};
    const raw = await res.text().catch(() => '');
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      payload = { message: raw.slice(0, 200) };
    }

    if (!res.ok) {
      return {
        sent: false,
        statusCode: res.status,
        errorMessage: payload.message || payload.error || raw.slice(0, 200) || 'resend_failed',
      };
    }

    return {
      sent: true,
      emailId: payload.id || null,
      statusCode: res.status,
    };
  } catch (e) {
    return {
      sent: false,
      statusCode: null,
      errorMessage: e.message,
    };
  }
}

async function sendUserConfirmation(entry) {
  if (!entry.email) {
    return {
      userEmailSent: false,
      userEmailId: null,
      userStatusCode: null,
      userEmailError: 'no_user_email',
    };
  }

  const { gameUrl } = getPreregEnv();
  const { subject, text, html } = formatUserEmail(entry, gameUrl);
  const result = await sendResendEmail({ to: entry.email, subject, text, html });

  return {
    userEmailSent: !!result.sent,
    userEmailId: result.emailId || null,
    userStatusCode: result.statusCode,
    userEmailError: result.sent ? null : (result.errorMessage || result.reason || 'send_failed'),
  };
}

async function sendAdminNotification(entry) {
  const { adminEmail } = getPreregEnv();
  if (!adminEmail) {
    return {
      adminEmailSent: false,
      adminEmailId: null,
      adminStatusCode: null,
      adminEmailError: 'missing_prereg_admin_email',
    };
  }

  const { subject, text } = formatAdminEmail(entry);
  const result = await sendResendEmail({ to: adminEmail, subject, text });

  return {
    adminEmailSent: !!result.sent,
    adminEmailId: result.emailId || null,
    adminStatusCode: result.statusCode,
    adminEmailError: result.sent ? null : (result.errorMessage || result.reason || 'send_failed'),
  };
}

async function sendPreregEmails(entry, { sendUser = true, sendAdmin = true } = {}) {
  const userPart = sendUser ? await sendUserConfirmation(entry) : {
    userEmailSent: false,
    userEmailId: null,
    userStatusCode: null,
    userEmailError: 'skipped',
  };
  const adminPart = sendAdmin ? await sendAdminNotification(entry) : {
    adminEmailSent: false,
    adminEmailId: null,
    adminStatusCode: null,
    adminEmailError: 'skipped',
  };

  return { ...userPart, ...adminPart };
}

function logPreregEmailResult(entryId, action, result) {
  const { adminEmail } = getPreregEnv();
  const logPayload = {
    entryId,
    action,
    adminEmailTarget: maskEmailForLog(adminEmail),
    userEmailSent: result.userEmailSent,
    adminEmailSent: result.adminEmailSent,
    userEmailId: result.userEmailId || null,
    adminEmailId: result.adminEmailId || null,
    userStatusCode: result.userStatusCode ?? null,
    adminStatusCode: result.adminStatusCode ?? null,
    userEmailError: result.userEmailError || null,
    adminEmailError: result.adminEmailError || null,
  };

  if (result.adminEmailSent) {
    console.info('[preregister] email delivery', JSON.stringify(logPayload));
  } else if (result.adminEmailError && result.adminEmailError !== 'skipped') {
    console.error('[preregister] ADMIN email failed', JSON.stringify(logPayload));
  } else {
    console.info('[preregister] email delivery', JSON.stringify(logPayload));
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
  const wantsResend = body.resend === true || body.resend === 'true' || body.resend === 1;
  const existing = await findExisting(email, telegram);

  if (existing) {
    if (wantsResend) {
      if (!existing.email) {
        return {
          status: 400,
          body: { error: 'Повторная отправка доступна только для заявок с email.' },
        };
      }

      ensureInviteCode(existing);
      await saveEntry(existing);

      const mail = await sendPreregEmails(existing, { sendUser: true, sendAdmin: false });
      logPreregEmailResult(existing.id, 'resend', mail);

      return {
        status: 200,
        body: {
          ok: true,
          resent: true,
          userEmailSent: mail.userEmailSent,
          message: mail.userEmailSent
            ? 'Письмо с invite-кодом отправлено повторно. Проверьте почту.'
            : 'Не удалось отправить письмо. Попробуйте позже.',
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        alreadyRegistered: true,
        canResend: !!existing.email,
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
    inviteCode: generateInviteCode(),
    createdAt: new Date().toISOString(),
    ip: ip ? crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16) : null,
  };

  await saveEntry(entry);

  const mail = await sendPreregEmails(entry, { sendUser: true, sendAdmin: true });
  logPreregEmailResult(entry.id, 'new', mail);

  return {
    status: 200,
    body: {
      ok: true,
      message: SUCCESS_MESSAGE,
      userEmailSent: mail.userEmailSent,
    },
  };
}

module.exports = {
  SUCCESS_MESSAGE,
  RESEND_API_URL,
  validatePreregisterInput,
  normalizeEmail,
  normalizeTelegram,
  processPreregister,
  generateInviteCode,
  ensureInviteCode,
  formatUserEmail,
  formatAdminEmail,
  sendResendEmail,
  sendUserConfirmation,
  sendAdminNotification,
  sendPreregEmails,
  logPreregEmailResult,
  maskEmailForLog,
  getPreregEnv,
  getPreregReadiness,
  findExisting,
  saveEntry,
  checkIpRateLimit,
};
