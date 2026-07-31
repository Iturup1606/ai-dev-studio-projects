/**
 * Модерация чата «Вестника»: жалоба на сообщение и личный чёрный список.
 *
 * Вынесено отдельным роутером, а не дописано в routes/social.js: тот файл
 * держит переписку и списки друзей, а это — сигналы администрации, у которых
 * своя модель хранения (см. ../chat-moderation.js).
 *
 * Жалоба мутирует ЧУЖОЙ профиль (нарушителя), поэтому подчиняется §18 AGENTS.md:
 * цель читаем через findUser/storage.loadUser (на холодном инстансе её нет в
 * users), а пишем через saveSecondaryUser с идемпотентным reapply — при
 * CAS-конфликте профиль перечитывается свежим и жалоба накладывается заново,
 * а не теряется вместе с чужим прогрессом.
 */
const moderation = require('../chat-moderation');

function registerChatModerationRoutes(app, { users, saveDataToDisk, saveSecondaryUser = null, findUser = null, storage = null }) {
  const caller = (req) => req.gameUser || users[req.body?.userId] || users[req.params?.userId] || null;

  // Цель жалобы может отсутствовать в памяти этого инстанса — тянем из KV,
  // иначе жалоба на игрока с другого сервера молча терялась бы.
  async function loadTarget(id) {
    if (!id) return null;
    if (findUser) {
      try {
        const u = await findUser(id);
        if (u) return u;
      } catch { /* фолбэк ниже */ }
    }
    if (storage?.loadUser) {
      try {
        const u = await storage.loadUser(id);
        if (u) { users[id] = u; return u; }
      } catch { /* KV недоступен — работаем по памяти */ }
    }
    return users[id] || null;
  }

  app.post('/api/social/report', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    if (!target) return res.status(404).json({ error: 'Игрок не найден' });

    const payload = {
      messageId: req.body?.messageId,
      channel: req.body?.channel,
      reason: req.body?.reason,
      text: req.body?.text,
    };
    // Кулдаун проверяем один раз (buildReport), запись накладываем отдельно:
    // reapply после CAS-конфликта обязан пройти без кулдауна, иначе жалоба
    // потеряется вместе с перечитанным профилем.
    const built = moderation.buildReport(user, target, payload);
    if (!built.ok) return res.status(429).json({ error: built.error });
    const applied = moderation.applyReport(target, built.entry);

    if (!applied.duplicate) {
      if (saveSecondaryUser) {
        await saveSecondaryUser(target.id, (fresh) => moderation.applyReport(fresh, built.entry));
      } else {
        await saveDataToDisk(target.id);
      }
    }
    return res.json({ ok: true, duplicate: !!applied.duplicate });
  });

  app.post('/api/social/mute', (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    // Чёрный список — на СВОЁМ профиле, чужой здесь не трогаем.
    const result = moderation.setMuted(user, String(req.body?.targetId || ''), req.body?.muted !== false);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk(user.id);
    return res.json({ muted: result.muted });
  });

  app.get('/api/social/muted/:userId', (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    return res.json({ muted: moderation.mutedIds(user) });
  });
}

module.exports = { registerChatModerationRoutes };
