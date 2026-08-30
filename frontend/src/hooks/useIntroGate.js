import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTG } from '../platform';
import { api } from '../utils/api.js';
import { isPlaceholderLordName } from '../utils/lordName';

/**
 * Гейт вступительного экрана (IntroScreen, ввод имени).
 *
 * Вне Telegram — историческое поведение: гейт по localStorage('eradon_nick'),
 * одна форма на устройство. В Telegram WebView localStorage гарантий
 * персистентности не даёт (клиент может снести его между сессиями — именно
 * поэтому в Bot API 9.0 появился DeviceStorage), поэтому в TG источник
 * истины — серверный ник из /api/init: до ответа интро не показываем вовсе
 * (introShown=true «pending», на экране LoadingScreen), а после — только
 * если ник плейсхолдерный.
 *
 * Решение принимается один раз на сессию (decidedRef): иначе поллинг
 * /api/user/:id, вернувший ещё не обновлённый профиль сразу после ввода
 * имени, переоткрывал бы форму поверх игры.
 */
export function useIntroGate({ user, setUser, setLordNick }) {
  const inTelegram = useMemo(() => isTG(), []);
  // Приватный режим / disabled storage: читаем как будто ключа нет.
  const [introShown, setIntroShown] = useState(() => {
    if (inTelegram) return true;
    try { return !!localStorage.getItem('eradon_nick'); } catch { return false; }
  });
  const decidedRef = useRef(false);

  useEffect(() => {
    if (!inTelegram || !user || decidedRef.current) return;
    decidedRef.current = true;
    setIntroShown(!isPlaceholderLordName(user.firstName));
  }, [inTelegram, user]);

  const handleIntroEnter = useCallback((nick, gender) => {
    try {
      localStorage.setItem('eradon_nick', nick);
      localStorage.setItem('eradon_gender', gender || 'male');
    } catch { /* ignore */ }
    setLordNick(nick);
    setIntroShown(true);
    // TG: форма показывается ПОСЛЕ /api/init, поэтому локальной записи мало —
    // ник надо зафиксировать на сервере, иначе следующая сессия снова увидит
    // плейсхолдер и снова покажет форму. Best-effort: при сбое локальный ник
    // уже стоит, а init повторит попытку по своей ветке (useGameLoader).
    if (inTelegram && user?.id && isPlaceholderLordName(user.firstName)) {
      api('/api/profile/nick', { userId: user.id, nick })
        .then((r) => {
          if (r?.user) setUser(r.user);
          if (r?.firstName) {
            setLordNick(r.firstName);
            try { localStorage.setItem('eradon_nick_uid', String(user.id)); } catch { /* ignore */ }
          }
        })
        .catch(() => { /* ignore */ });
    }
  }, [inTelegram, user, setUser, setLordNick]);

  return { introShown, handleIntroEnter };
}
