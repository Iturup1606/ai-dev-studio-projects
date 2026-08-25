/** In-game mail, reward claiming and protected admin campaigns. */

const crypto = require('crypto');
const { MATERIAL_KEYS } = require('./craft-config');
const { addMaterial } = require('./materials');

const MAIL_TYPES = new Set(['news', 'gift', 'compensation', 'system']);
const AUDIENCE_TYPES = new Set(['all', 'active_30d', 'user_ids']);
const REWARD_LIMITS = Object.freeze({
  gold: 10_000_000,
  wood: 10_000_000,
  stone: 10_000_000,
  iron: 10_000_000,
  // 2.0.25: потолок поднят с 10 000 — призовые рейтингов выросли, и первое
  // место застройки (20 000💎) в старый лимит не пролезало: deliverRewardMail
  // бросал «Превышен лимит награды crystals», и вся выдача призов падала на
  // первом же победителе. Запас до 25 000 оставлен намеренно: лимит нужен как
  // защита от опечатки в админской рассылке, а не как потолок призов.
  crystals: 25_000,
  summonCards: 100,
  heroDust: 100_000,
  // 1.9.28: рубины нужны письму с остатками сезонного пропуска — на дорожке
  // Diamond их 650 за сезон, и терять их при сбросе нельзя.
  bloodRubies: 10_000,
});
const MAX_MAILBOX_SIZE = 100;
// Рассылка по сотням профилей = сотня KV-записей: сохраняем получателей
// батчами, чтобы не ударить в KV всеми CAS-записями одновременно.
const MAIL_SAVE_BATCH = 25;
// Сверх этого числа получателей рассылку нужно явно подтвердить
// (confirmLargeCampaign) — защита от случайной мега-рассылки.
const MAX_CAMPAIGN_RECIPIENTS = 500;

function cleanText(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

function normalizeRewards(input = {}) {
  const rewards = {};
  for (const key of Object.keys(input || {})) {
    if (!Object.prototype.hasOwnProperty.call(REWARD_LIMITS, key) && Number(input[key]) > 0) {
      throw new Error(`Неподдерживаемая награда: ${key}`);
    }
  }
  for (const [key, limit] of Object.entries(REWARD_LIMITS)) {
    const raw = Number(input?.[key] || 0);
    if (!Number.isFinite(raw) || raw < 0) throw new Error(`Некорректное количество: ${key}`);
    const amount = Math.floor(raw);
    if (amount > limit) throw new Error(`Превышен лимит награды ${key}: ${limit}`);
    if (amount > 0) rewards[key] = amount;
  }
  return rewards;
}

function hasRewards(rewards) {
  return Object.values(rewards || {}).some((amount) => Number(amount) > 0);
}

/**
 * Материалы в письме (2.0.21, заказ владельца: «отправленные материалы должны
 * приходить через почту»).
 *
 * Раньше админская выдача материалов шла молча в профиль: ресурсы игрок получал
 * письмом с кнопкой «Забрать» и понимал, откуда они, а ядра заточки и камни
 * просто появлялись в рюкзаке — без следа, без причины и без уведомления.
 * Игрок не видел, что ему что-то выдали, и писал повторно.
 *
 * Отдельным полем, а не внутри rewards: у наград свой список ключей и свои
 * лимиты, завязанные на ресурсный леджер, а материалы начисляются через
 * addMaterial (у них нет TRACKED_KEYS). Смешать их в один объект — это ровно та
 * ошибка, из-за которой крафт камня однажды списывал материалы и ничего не
 * начислял.
 */
const MATERIAL_REWARD_LIMIT = 100_000;

function normalizeMaterials(input = {}) {
  const out = {};
  for (const [key, raw] of Object.entries(input || {})) {
    if (!MATERIAL_KEYS.includes(key)) throw new Error(`Неподдерживаемый материал: ${key}`);
    const amount = Math.floor(Number(raw) || 0);
    if (!Number.isFinite(amount) || amount < 0) throw new Error(`Некорректное количество: ${key}`);
    if (amount > MATERIAL_REWARD_LIMIT) {
      throw new Error(`Превышен лимит материала ${key}: ${MATERIAL_REWARD_LIMIT}`);
    }
    if (amount > 0) out[key] = amount;
  }
  return out;
}

function hasMaterials(materials) {
  return Object.values(materials || {}).some((amount) => Number(amount) > 0);
}

/** Есть ли в письме хоть что-то к получению — награды ИЛИ материалы. */
function mailHasPayload(mail) {
  return hasRewards(mail?.rewards) || hasMaterials(mail?.materials);
}

function normalizeAudience(input = {}) {
  const type = AUDIENCE_TYPES.has(input.type) ? input.type : 'all';
  const rawIds = Array.isArray(input.userIds)
    ? input.userIds
    : String(input.userIds || '').split(/[\s,;]+/);
  const userIds = [...new Set(rawIds.map((id) => cleanText(id, 128)).filter(Boolean))].slice(0, 1000);
  if (type === 'user_ids' && !userIds.length) throw new Error('Укажите хотя бы один ID игрока');
  return { type, userIds: type === 'user_ids' ? userIds : [] };
}

function normalizeMailDraft(input = {}) {
  const type = MAIL_TYPES.has(input.type) ? input.type : 'news';
  const title = cleanText(input.title, 80);
  const body = cleanText(input.body, 2000);
  if (title.length < 3) throw new Error('Заголовок должен содержать минимум 3 символа');
  if (!body) throw new Error('Введите текст письма');
  const rewards = normalizeRewards(input.rewards);
  if (type === 'news' && hasRewards(rewards)) throw new Error('Новостное письмо не должно содержать награду');
  const expiresDays = Math.max(1, Math.min(30, Math.floor(Number(input.expiresDays) || (type === 'compensation' ? 30 : 14))));
  return { type, title, body, rewards, expiresDays, audience: normalizeAudience(input.audience) };
}

function resolveRecipients(users, audience, now = Date.now()) {
  const rows = Object.values(users || {}).filter((user) => user?.id);
  if (audience.type === 'user_ids') {
    const wanted = new Set(audience.userIds);
    return rows.filter((user) => wanted.has(user.id)).sort((a, b) => a.id.localeCompare(b.id));
  }
  if (audience.type === 'active_30d') {
    const threshold = now - 30 * 86400000;
    return rows.filter((user) => Number(user.lastUpdate || user.updatedAt || user.createdAt || 0) >= threshold)
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Подпись предпросмотра считается по САМОМУ ПИСЬМУ, а не по списку получателей.
 *
 * Раньше в хэш входил состав, и отправка пересчитывала его заново. На живой
 * игре состав между «рассчитать» и «отправить» меняется всегда: кто-то
 * зарегистрировался, у кого-то lastUpdate перешёл границу 30 дней. Хуже того,
 * предпросмотр считался по карточкам игроков, а доставка — по карте `users`,
 * куда к тому моменту подгружены только получатели: наборы не совпадали
 * никогда, и админ получал «Предпросмотр устарел» на каждой отправке.
 *
 * Что подпись защищает по-прежнему: текст, тип, награды, срок и ОПИСАНИЕ
 * аудитории (audience входит в draft) — подменить их после расчёта нельзя.
 * Массовость по-прежнему ограничена MAX_CAMPAIGN_RECIPIENTS с явным
 * подтверждением, уже по свежему числу получателей.
 */
function draftHash(draft) {
  return crypto.createHash('sha256').update(JSON.stringify({ v: 2, draft })).digest('hex');
}

function signPreview(hash, secret, expiresAt) {
  const payload = Buffer.from(JSON.stringify({ hash, expiresAt })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyPreview(token, expectedHash, secret, now = Date.now()) {
  try {
    const [payload, signature] = String(token || '').split('.');
    if (!payload || !signature) return false;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded.hash === expectedHash && Number(decoded.expiresAt) >= now;
  } catch {
    return false;
  }
}

function rewardTotals(rewards, recipientCount) {
  return Object.fromEntries(Object.entries(rewards || {}).map(([key, amount]) => [key, amount * recipientCount]));
}

function buildMailPreview(users, input, secret, now = Date.now()) {
  if (!secret) throw new Error('Admin API disabled');
  const draft = normalizeMailDraft(input);
  const recipients = resolveRecipients(users, draft.audience, now);
  if (!recipients.length) throw new Error('Получатели не найдены');
  const recipientIds = recipients.map((user) => user.id);
  const hash = draftHash(draft);
  const tokenExpiresAt = now + 10 * 60 * 1000;
  return {
    draft,
    recipientIds,
    preview: {
      recipientCount: recipientIds.length,
      rewardsPerPlayer: draft.rewards,
      rewardTotals: rewardTotals(draft.rewards, recipientIds.length),
      tokenExpiresAt,
      sampleUserIds: recipientIds.slice(0, 10),
    },
    previewToken: signPreview(hash, secret, tokenExpiresAt),
  };
}

function ensureMailbox(user) {
  if (!Array.isArray(user.mailbox)) user.mailbox = [];
  user.mailbox = user.mailbox.filter((mail) => mail?.id && mail?.title).slice(0, MAX_MAILBOX_SIZE);
  return user.mailbox;
}

function publicMailbox(user, now = Date.now()) {
  return ensureMailbox(user)
    .filter((mail) => !mail.expiresAt || mail.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((mail) => ({
      id: mail.id,
      campaignId: mail.campaignId,
      type: mail.type,
      title: mail.title,
      body: mail.body,
      rewards: { ...(mail.rewards || {}) },
      // Материалы идут отдельным полем — у них своё начисление (addMaterial) и
      // свой показ в письме. Пустой объект, если письмо без материалов.
      materials: { ...(mail.materials || {}) },
      createdAt: mail.createdAt,
      expiresAt: mail.expiresAt,
      readAt: mail.readAt || null,
      claimedAt: mail.claimedAt || null,
      hasReward: mailHasPayload(mail),
    }));
}

function publicMailSummary(user, now = Date.now()) {
  const visible = publicMailbox(user, now);
  return {
    total: visible.length,
    unreadCount: visible.filter((mail) => !mail.readAt).length,
    claimableCount: visible.filter((mail) => mail.hasReward && !mail.claimedAt).length,
  };
}

/**
 * Положить письмо кампании в ящик одного игрока. ИДЕМПОТЕНТНА: гейт по
 * campaignId — повторный вызов ничего не меняет и возвращает false.
 *
 * Отдельной функцией она нужна не только доставке: при CAS-конфликте профиль
 * получателя перечитывается свежим, и письмо надо вложить в НЕГО заново, иначе
 * запись уедет без письма (см. saveRecipients в маршруте отправки).
 *
 * @returns {boolean} письмо реально добавлено
 */
function putCampaignMail(user, draft, { campaignId, now = Date.now(), expiresAt, seasonId = null }) {
  if (!user) return false;
  const mailbox = ensureMailbox(user);
  if (mailbox.some((mail) => mail.id === campaignId)) return false;
  mailbox.unshift({
    id: campaignId,
    campaignId,
    type: draft.type,
    title: draft.title,
    body: draft.body,
    rewards: { ...draft.rewards },
    seasonId: hasRewards(draft.rewards) ? seasonId : null,
    createdAt: now,
    expiresAt,
    readAt: null,
    claimedAt: null,
  });
  user.mailbox = mailbox.slice(0, MAX_MAILBOX_SIZE);
  return true;
}

function deliverMailCampaign(users, prepared, token, secret, { now = Date.now(), seasonId = null } = {}) {
  if (!verifyPreview(token, draftHash(prepared.draft), secret, now)) {
    throw new Error('Предпросмотр устарел — выполните расчёт ещё раз');
  }
  // Состав берём тот, что посчитан вместе с этим письмом (prepared), а не
  // пересчитываем из другого источника: иначе доставка и предпросмотр
  // расходятся. Пропавших игроков молча пропускаем.
  const recipients = (prepared.recipientIds || [])
    .map((id) => users[id])
    .filter((user) => user?.id);
  const recipientIds = recipients.map((user) => user.id);

  const campaignId = `mail_${crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 24)}`;
  const expiresAt = now + prepared.draft.expiresDays * 86400000;
  let delivered = 0;
  for (const user of recipients) {
    if (putCampaignMail(user, prepared.draft, { campaignId, now, expiresAt, seasonId })) delivered += 1;
  }
  return {
    campaignId,
    delivered,
    alreadyDelivered: recipients.length - delivered,
    // Сколько получателей из расчёта не нашлось (профиль не загрузился/удалён) —
    // чтобы «доставлено 120 из 125» не выглядело молчаливой потерей.
    missing: Math.max(0, (prepared.recipientIds || []).length - recipients.length),
    recipientIds,
    expiresAt,
  };
}

// 1.5.8: доставить ОДНОМУ игроку награду как письмо-подарок (новость с кнопкой
// «Забрать») вместо прямого начисления. Используется для офлайн-пушей: призы
// конкурса, реф-награды и т.п. Возвращает id письма или null (если наград нет).
let rewardMailSeq = 0;
function deliverRewardMail(user, {
  title, body = '', rewards, materials, source = 'reward', now = Date.now(), expiresDays = 30,
} = {}) {
  if (!user) return null;
  const norm = normalizeRewards(rewards);
  const normMaterials = normalizeMaterials(materials);
  // Письмо с одними материалами — законный случай (выдача ядер заточки): раньше
  // такая выдача уходила мимо почты, и игрок не узнавал о ней вовсе.
  if (!hasRewards(norm) && !hasMaterials(normMaterials)) return null;
  const mailbox = ensureMailbox(user);
  rewardMailSeq += 1;
  const id = `rw_${source}_${now.toString(36)}_${rewardMailSeq.toString(36)}`;
  mailbox.unshift({
    id,
    campaignId: null,
    type: 'gift',
    title: cleanText(title, 80) || 'Награда',
    body: cleanText(body, 2000) || '',
    rewards: norm,
    materials: normMaterials,
    source,
    seasonId: null,
    createdAt: now,
    expiresAt: now + Math.max(1, expiresDays) * 86400000,
    readAt: null,
    claimedAt: null,
  });
  user.mailbox = mailbox.slice(0, MAX_MAILBOX_SIZE);
  return id;
}

function markMailRead(user, mailId, now = Date.now()) {
  const mail = ensureMailbox(user).find((item) => item.id === mailId);
  if (!mail) throw new Error('Письмо не найдено');
  if (mail.expiresAt && mail.expiresAt <= now) throw new Error('Срок письма истёк');
  if (!mail.readAt) mail.readAt = now;
  return mail;
}

function claimMailReward(user, mailId, grantRewards, now = Date.now()) {
  const mail = markMailRead(user, mailId, now);
  if (!mailHasPayload(mail)) throw new Error('В письме нет награды');
  if (mail.claimedAt) throw new Error('Награда уже получена');
  mail.claimedAt = now;
  try {
    // Материалы идут третьим аргументом: колбэк начисляет их через addMaterial,
    // ресурсный леджер их ключей не знает и молча проглотил бы.
    grantRewards({ ...mail.rewards }, mail, { ...(mail.materials || {}) });
  } catch (error) {
    mail.claimedAt = null;
    throw error;
  }
  return { mail, rewards: { ...mail.rewards }, materials: { ...(mail.materials || {}) } };
}

/**
 * «Забрать всё» (1.9.3, раздел «Вестник»).
 *
 * Идёт по письмам последовательно тем же claimMailReward — то есть каждая
 * награда проходит через тот же ledger с transactionId `mail:{id}:{user}`, что
 * и одиночное получение. Поэтому повторный клик по кнопке ничего не задваивает,
 * а частичный успех (одно письмо протухло, второе уже получено) не отменяет
 * остальные: неудачное письмо просто попадает в failed и цикл идёт дальше.
 */
function claimAllMailRewards(user, grantRewards, now = Date.now()) {
  const claimable = ensureMailbox(user).filter((mail) => (
    mailHasPayload(mail)
    && !mail.claimedAt
    && (!mail.expiresAt || mail.expiresAt > now)
  ));
  const total = {};
  const totalMaterials = {};
  const claimedIds = [];
  const failed = [];
  for (const mail of claimable) {
    try {
      const { rewards, materials } = claimMailReward(user, mail.id, grantRewards, now);
      claimedIds.push(mail.id);
      for (const [key, amount] of Object.entries(rewards)) {
        total[key] = (total[key] || 0) + amount;
      }
      for (const [key, amount] of Object.entries(materials || {})) {
        totalMaterials[key] = (totalMaterials[key] || 0) + amount;
      }
    } catch (error) {
      failed.push({ id: mail.id, error: error.message });
    }
  }
  return { claimedIds, rewards: total, materials: totalMaterials, failed };
}

function registerAdminMailRoutes(app, {
  users, adminAuth, adminAudit = null, adminSecret, saveDataToDisk,
  // Сейв без автоочереди запроса: рассылка сама обрабатывает CAS-конфликт и
  // повторяет запись, а очередь persistMiddleware ответила бы 503 по уже
  // обработанному отказу. Не передан (тесты логики) — работаем обычным сейвом.
  saveUsersDirect = null,
  currentSeason, storage = null,
}) {
  const saveUsers = (...ids) => (
    saveUsersDirect ? saveUsersDirect(ids) : saveDataToDisk(...ids)
  );
  // Получатели рассылки — ВСЕ игроки из KV, а не только те, кто оказался в памяти
  // этого serverless-инстанса (раньше рассылка/превью видели 1–2 игроков вместо
  // всех). Догружаем недостающих в общий users, чтобы deliver + saveDataToDisk
  // видели и мутировали их. Фолбэк на in-memory, если KV недоступен.
  // Таргетинг (кому писать) считается по КАРТОЧКАМ: resolveRecipients смотрит
  // только id и время последней активности — тащить для этого профили всей базы
  // (85 КБ × N) незачем. Профили нужны лишь для самой доставки, их грузим
  // адресно ниже, батчами.
  async function audienceDirectory() {
    if (storage?.useKv) {
      const { loadPlayerCards } = require('./player-cards');
      const cards = await loadPlayerCards(storage);
      if (cards) return { ...cards, ...users };
    }
    return withAllPlayers();
  }

  /**
   * Сохранить получателей, не роняя рассылку из-за одного конфликтного профиля.
   *
   * Быстрый путь — батч как раньше. Если батч отклонён по CAS (кто-то из
   * получателей играет прямо сейчас), разбираем его поштучно: конфликтному
   * профилю перечитываем свежую копию, накладываем reapply (идемпотентную
   * вкладку письма) и пишем ещё раз.
   *
   * @returns {Promise<string[]>} id, которых сохранить не удалось
   */
  async function saveRecipients(ids, reapply) {
    const failed = [];
    const conflict = (e) => e?.code === 'STORAGE_CONFLICT';

    for (let i = 0; i < ids.length; i += MAIL_SAVE_BATCH) {
      const batch = ids.slice(i, i + MAIL_SAVE_BATCH);
      try {
        await saveUsers(...batch);
        continue;
      } catch (e) {
        if (!conflict(e)) throw e; // не про конфликт — это настоящая авария
      }
      for (const id of batch) {
        try {
          await saveUsers(id);
        } catch (e) {
          if (!conflict(e) || !storage?.useKv || typeof storage.loadUser !== 'function') {
            failed.push(id);
            continue;
          }
          try {
            const fresh = await storage.loadUser(id);
            if (!fresh) { failed.push(id); continue; }
            users[id] = fresh;
            if (typeof reapply === 'function') reapply(users[id]);
            await storage.saveUser(id, users[id]);
            console.log('[mail][recipient-retry-ok]', JSON.stringify({ userId: id }));
          } catch (e2) {
            console.warn('[mail][recipient-save-failed]', JSON.stringify({ userId: id, error: e2?.message || String(e2) }));
            failed.push(id);
          }
        }
      }
    }
    return failed;
  }

  /**
   * Догрузить ПРОФИЛИ выбранных получателей в общий users, чтобы deliver и
   * saveDataToDisk видели и мутировали их. Батчами: сотни профилей одним
   * запросом не читаем (лимит Upstash), а по одному — это сотни round-trip'ов.
   */
  async function loadRecipientProfiles(ids) {
    const missing = ids.filter((id) => !users[id]);
    if (!missing.length || !storage?.useKv) return;
    if (typeof storage.loadUsersByIds === 'function') {
      const loaded = await storage.loadUsersByIds(missing);
      for (const [id, u] of Object.entries(loaded)) { if (u?.id) users[id] = u; }
      return;
    }
    for (const id of missing) {
      try { const u = await storage.loadUser(id); if (u?.id) users[id] = u; } catch { /* пропускаем */ }
    }
  }

  async function withAllPlayers() {
    if (storage?.useKv && typeof storage.loadAllUsers === 'function') {
      try {
        const map = await storage.loadAllUsers();
        if (map) for (const [id, u] of Object.entries(map)) { if (!users[id] && u?.id) users[id] = u; }
      } catch { /* KV недоступен (напр. лимит) — работаем по in-memory */ }
    }
    return users;
  }

  app.post('/api/admin/mail/preview', adminAuth, async (req, res) => {
    try {
      // Превью считает только СОСТАВ получателей — карточек достаточно.
      const all = await audienceDirectory();
      const prepared = buildMailPreview(all, req.body, adminSecret);
      res.json({
        draft: prepared.draft,
        preview: {
          ...prepared.preview,
          maxRecipients: MAX_CAMPAIGN_RECIPIENTS,
          overLimit: prepared.preview.recipientCount > MAX_CAMPAIGN_RECIPIENTS,
        },
        previewToken: prepared.previewToken,
      });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/admin/mail/send', adminAuth, async (req, res) => {
    try {
      // Состав — по карточкам; профили получателей догрузим адресно перед доставкой.
      const directory = await audienceDirectory();
      const prepared = buildMailPreview(directory, req.body?.draft, adminSecret);
      // Сверх лимита — только с явным подтверждением массовой рассылки
      // (фронт показывает отдельное предупреждение и шлёт confirmLargeCampaign).
      if (prepared.preview.recipientCount > MAX_CAMPAIGN_RECIPIENTS && req.body?.confirmLargeCampaign !== true) {
        return res.status(400).json({
          error: `Получателей ${prepared.preview.recipientCount} — больше лимита ${MAX_CAMPAIGN_RECIPIENTS}. Подтвердите массовую рассылку.`,
          code: 'LARGE_CAMPAIGN_CONFIRM_REQUIRED',
          recipientCount: prepared.preview.recipientCount,
          maxRecipients: MAX_CAMPAIGN_RECIPIENTS,
        });
      }
      // Доставка мутирует ПРОФИЛИ — читаем ровно получателей, а не всю базу.
      await loadRecipientProfiles(prepared.recipientIds);
      const result = deliverMailCampaign(users, prepared, req.body?.previewToken, adminSecret, {
        seasonId: currentSeason().seasonId,
      });
      // Сохраняем получателей батчами: сотни профилей — сотни CAS-записей, без
      // батчирования они уходят в KV все одновременно.
      //
      // Конфликт ОДНОГО получателя не должен рушить всю рассылку: saveGameData
      // пишет батч одним Promise.all, и профиль игрока, который прямо сейчас
      // играет, отклонял запись целиком — админ получал 503, хотя часть писем
      // уже легла в KV. Теперь конфликтный профиль перечитывается свежим, письмо
      // вкладывается в него заново (putCampaignMail идемпотентна по campaignId)
      // и пишется повторно; кого не удалось сохранить даже так — попадает в
      // ответ отдельным числом, а не молча теряется.
      const failedIds = await saveRecipients(result.recipientIds, (fresh) => {
        putCampaignMail(fresh, prepared.draft, {
          campaignId: result.campaignId,
          expiresAt: result.expiresAt,
          seasonId: currentSeason().seasonId,
        });
      });
      if (adminAudit) {
        adminAudit.record(req, {
          action: 'mail.send',
          target: null,
          meta: {
            campaignId: result.campaignId,
            delivered: result.delivered,
            title: prepared.draft.title,
            audience: prepared.draft.audience?.type,
          },
        });
      }
      res.json({
        result: {
          campaignId: result.campaignId,
          delivered: result.delivered,
          alreadyDelivered: result.alreadyDelivered,
          missing: result.missing,
          // Доставлено в память, но не записано в KV даже после повтора. Ноль в
          // норме; если не ноль — повторная отправка того же письма безопасна
          // (гейт по campaignId) и добьёт остаток.
          unsaved: failedIds.length,
          unsavedUserIds: failedIds.slice(0, 20),
          expiresAt: result.expiresAt,
        },
      });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });
}

/**
 * ВНИМАНИЕ: у роутов ниже НЕТ собственной проверки сессии. Их защищает только
 * то, что registerPlayerMailRoutes вызывается в server.js ПОСЛЕ
 * app.use(authMiddleware) — разница в несколько строк. Перенос вызова выше
 * рубежа откроет чужую почту и начисление наград по id из пути.
 * Рубеж закреплён тестом tests/public-routes-boundary.test.js.
 */
function registerPlayerMailRoutes(app, { users, ac, publicState, saveDataToDisk }) {
  app.get('/api/mail/:userId', (req, res) => {
    const user = req.gameUser || users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    return res.json({ messages: publicMailbox(user), summary: publicMailSummary(user) });
  });

  app.post('/api/mail/read', (req, res) => {
    const user = req.gameUser || users[req.body?.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    try {
      markMailRead(user, req.body?.mailId);
      saveDataToDisk(user.id);
      return res.json({ messages: publicMailbox(user), summary: publicMailSummary(user) });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  // «Забрать всё» — один запрос вместо серии кликов. Отдельный маршрут, а не
  // цикл на клиенте: серия POST'ов с фронта половину теряла на CAS-конфликтах
  // сохранения профиля, и игрок видел «часть наград пропала».
  /**
   * Начисление содержимого письма — ОДНО на оба маршрута (2.0.21).
   *
   * Раньше «Забрать» и «Забрать всё» имели каждый свою копию начисления, и они
   * разошлись: одиночное получение уводило рубины в addBloodRubies, а «Забрать
   * всё» гнало их общим applyResourceChange, которому ключ bloodRubies
   * неизвестен, — то есть рубины из письма пропадали при массовом получении.
   * Три вида валюты живут в трёх местах профиля, поэтому раскладка здесь одна.
   */
  function grantMailPayload(user, rewards, mail, materials, req, { bulk = false } = {}) {
    const { bloodRubies, ...resources } = rewards || {};
    if (bloodRubies > 0) {
      require('./account-talents').addBloodRubies(user, bloodRubies, 'mail_reward');
    }
    if (Object.keys(resources).length > 0) {
      ac.applyResourceChange(user, resources, {
        actionType: `mail_${mail.type || 'system'}`,
        requestId: req.securityContext?.requestId,
        // Один и тот же ключ у обоих маршрутов: повторный клик или ретрай сети
        // не выдаёт награду второй раз.
        transactionId: `mail:${mail.id}:${user.id}`,
        meta: { campaignId: mail.campaignId || mail.id, ...(bulk ? { bulk: true } : {}) },
      });
    }
    // Материалы — только через addMaterial: ресурсный леджер их ключей не знает
    // и молча проглотил бы начисление (так однажды пропадал крафт камня).
    for (const [key, amount] of Object.entries(materials || {})) {
      if (amount > 0) addMaterial(user, key, amount);
    }
  }

  app.post('/api/mail/claim-all', (req, res) => {
    const user = req.gameUser || users[req.body?.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    try {
      const result = claimAllMailRewards(user, (rewards, mail, materials) => {
        grantMailPayload(user, rewards, mail, materials, req, { bulk: true });
      });
      saveDataToDisk(user.id);
      return res.json({
        claimed: result.claimedIds.length,
        rewards: result.rewards,
        materials: result.materials,
        failed: result.failed,
        messages: publicMailbox(user),
        summary: publicMailSummary(user),
        user: publicState(user),
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/mail/claim', (req, res) => {
    const user = req.gameUser || users[req.body?.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    try {
      const claimed = claimMailReward(user, req.body?.mailId, (rewards, mail, materials) => {
        grantMailPayload(user, rewards, mail, materials, req);
      });
      saveDataToDisk(user.id);
      return res.json({
        rewards: claimed.rewards,
        materials: claimed.materials,
        messages: publicMailbox(user),
        summary: publicMailSummary(user),
        user: publicState(user),
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });
}

module.exports = {
  REWARD_LIMITS,
  MAIL_SAVE_BATCH,
  MAX_CAMPAIGN_RECIPIENTS,
  normalizeRewards,
  normalizeMailDraft,
  resolveRecipients,
  buildMailPreview,
  deliverMailCampaign,
  deliverRewardMail,
  ensureMailbox,
  publicMailbox,
  publicMailSummary,
  markMailRead,
  claimMailReward,
  claimAllMailRewards,
  registerAdminMailRoutes,
  registerPlayerMailRoutes,
};
