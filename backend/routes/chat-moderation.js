/**
 * Модерация чата «Вестника»: жалоба на сообщение и личный чёрный список.
 *
 * Вынесено отдельным роутером, а не дописано в routes/social.js: тот файл
 * держит переписку и списки друзей, а это — сигналы администрации, у которых
 * своя модель хранения (см. ../chat-moderation.js).
 */
const moderation = require('../chat-moderation');

function registerChatModerationRoutes(app, { users, saveDataToDisk, storage = null }) {
  const caller = (req) => req.gameUser || users[req.body?.userId] || users[req.params?.userId] || null;

  // Цель жалобы может отсутствовать в памяти этого инстанса — тянем из KV,
  // иначе жалоба на игрока с другого сервера молча терялась бы.
  async function loadTarget(id) {
    if (!id) return null;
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
    const result = moderation.reportMessage(user, target, {
      messageId: req.body?.messageId,
      channel: req.body?.channel,
      reason: req.body?.reason,
      text: req.body?.text,
    });
    if (!result.ok) return res.status(429).json({ error: result.error });
    // Жалоба живёт на профиле нарушителя — сохраняем именно его.
    if (!result.duplicate) saveDataToDisk(target.id);
    return res.json({ ok: true, duplicate: !!result.duplicate });
  });

  app.post('/api/social/mute', (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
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
