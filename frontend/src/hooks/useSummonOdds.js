import { useEffect, useState } from 'react';
import { api } from '../utils/api';

/**
 * Summon odds come from the backend (/api/summon/odds), never a hand-copied
 * string — the numbers the player reads are the exact numbers the roll uses.
 * Cached at module scope so the Altar renders it once per session.
 */
let cache = null;
let inflight = null;

export function useSummonOdds() {
  const [data, setData] = useState(cache);

  useEffect(() => {
    if (cache) { setData(cache); return; }
    let alive = true;
    inflight = inflight || api('/api/summon/odds');
    inflight
      .then((res) => {
        if (res && Array.isArray(res.odds)) cache = res;
        if (alive) setData(cache);
      })
      .catch(() => { /* Altar falls back to no table; tooltip still explains pity */ })
      .finally(() => { inflight = null; });
    return () => { alive = false; };
  }, []);

  return data;
}
