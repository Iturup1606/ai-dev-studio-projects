import { api } from './api.js';

export function trackGameEvent(userId, event, meta = {}) {
  if (!event) return;
  api('/api/analytics/event', { userId, event, meta }).catch(() => {});
}
