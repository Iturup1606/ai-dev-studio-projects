import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { NAV_TABS } from '../constants/appChrome';
import GameButton from './GameButton';
import NavIcon from './NavIcon';

// Длительность transform/opacity у .bottom-nav (index.css). Держим числом здесь:
// после её истечения панель убирается из потока целиком.
export const NAV_HIDE_MS = 350;

/**
 * Скрытая панель уезжает вниз через translateY(110%) — красиво, но на ДЕСКТОПЕ
 * это создавало браузерную полосу прокрутки. Причина: там body — колонка 480px
 * с transform (index.css, @media min-width:768px), а значит containing block для
 * position:fixed. Уехавшая под нижний край панель становится прокручиваемой
 * областью документа: замер на проде — scrollHeight 991 против высоты 900,
 * ровно 91px, и внешняя полоса поверх внутренней.
 *
 * Убрать transform из hidden-состояния нельзя — потеряется анимация. Поэтому
 * панель ДОЕЗЖАЕТ вниз, и только после этого выключается display:none: полосы
 * нет, анимация сохранена. Обратный показ идёт через кадр «внизу и видима»,
 * иначе браузер не проиграет въезд из display:none.
 */
export default function BottomNav({ active, onChange, onSoon, lordLevel = 1, hidden = false }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState(hidden ? 'gone' : 'shown');

  useEffect(() => {
    if (hidden) {
      if (phase === 'gone') return undefined;
      if (phase !== 'hiding') { setPhase('hiding'); return undefined; }
      // Таймер ставим ИМЕННО в фазе hiding: эффект перезапускается на смене
      // phase, и его cleanup снял бы таймер, заведённый в прошлом проходе —
      // панель осталась бы в потоке, а полоса на месте.
      const id = setTimeout(() => setPhase('gone'), NAV_HIDE_MS);
      return () => clearTimeout(id);
    }
    if (phase === 'gone') {
      // Кадр «уже в потоке, но ещё внизу» — с него transition отработает въезд.
      setPhase('appearing');
      return undefined;
    }
    if (phase === 'appearing') {
      const raf = requestAnimationFrame(() => setPhase('shown'));
      return () => cancelAnimationFrame(raf);
    }
    if (phase !== 'shown') setPhase('shown');
    return undefined;
  }, [hidden, phase]);

  const cls = [
    'bottom-nav',
    phase !== 'shown' ? 'bottom-nav--hidden' : '',
    phase === 'gone' ? 'bottom-nav--gone' : '',
  ].filter(Boolean).join(' ');

  return (
    <nav className={cls} aria-label="Main menu" aria-hidden={phase === 'gone' ? 'true' : undefined}>
      {NAV_TABS.map((tab) => {
        const locked = (tab.unlockLordLevel || 1) > lordLevel;
        return (
        <GameButton
          key={tab.key}
          type="button"
          className={`nav-btn ${active === tab.key ? 'nav-btn-active' : ''} ${locked ? 'nav-btn--locked' : ''}`}
          data-testid={`nav-${tab.key}`}
          onClick={() => {
            if (locked) onSoon(t('hub.navLocked', { tab: t(`nav.${tab.key}`), level: tab.unlockLordLevel }));
            else onChange(tab.key);
          }}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          <span className="nav-btn__icon-wrap">
            <NavIcon src={tab.img} alt="" />
          </span>
          <span className="nav-label">{locked ? `🔒 ${t(`nav.${tab.key}`)}` : t(`nav.${tab.key}`)}</span>
        </GameButton>
        );
      })}
    </nav>
  );
}
