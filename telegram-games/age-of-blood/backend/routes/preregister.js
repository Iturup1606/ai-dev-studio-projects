/**
 * POST /api/preregister — beta waitlist from landing page.
 */
const preregister = require('../preregister');

function registerPreregisterRoutes(app) {
  app.post('/api/preregister', async (req, res) => {
    try {
      const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim()
        || req.headers['x-real-ip']
        || req.socket?.remoteAddress
        || '';

      const result = await preregister.processPreregister(req.body || {}, { ip });
      return res.status(result.status).json(result.body);
    } catch (e) {
      console.error('[preregister] handler error:', e.message);
      return res.status(500).json({
        error: 'Не удалось отправить заявку. Попробуйте ещё раз.',
      });
    }
  });
}

module.exports = { registerPreregisterRoutes };
