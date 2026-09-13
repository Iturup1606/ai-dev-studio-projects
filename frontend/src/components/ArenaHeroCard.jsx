import React from 'react';
import './ArenaHeroCard.css';

const FRAME = { mythic: 'frame_mythic', legendary: 'frame_red', epic: 'frame_gold', rare: 'frame_blue', uncommon: 'frame_blue', common: 'frame_gray' };
// Маска арта по редкости — та же, что в ArenaHeroCard.css (.ba-card--* .pic).
const MASK = { mythic: 'mask_mythic', legendary: 'mask_red', epic: 'mask_gold' };

/**
 * Рамка и маска карточки сборника по редкости — для движка боя, который
 * рисует те же карточки в HUD (карточки героев под полосой здоровья).
 */
export function arenaCardAssets(rarity) {
  const r = String(rarity || 'common').toLowerCase();
  return {
    frame: `/images/battle-arena/ui/${FRAME[r] || 'frame_blue'}.png`,
    mask: `/images/battle-arena/ui/${MASK[r] || 'mask_blue'}.png`,
  };
}
const STAR = 'M12 2l2.9 6.26L21.5 9l-4.75 4.5L18 20.5 12 17l-6 3.5 1.25-7L2.5 9l6.6-.74z';

/**
 * ArenaHeroCard — карточка героя точь-в-точь как в battle-arena (рамка по
 * редкости incl. mythic, маска силуэта, тег класса, иконка навыка, имя, уровень,
 * звёзды), но на данных игрока AoB. Рамки/маски — из /images/battle-arena/ui/.
 */
export default function ArenaHeroCard({
  hero = {},
  name, rarity, portrait, fallbackPortrait, classLabel, level, stars, passiveIcon,
  inTeam, upgradable, selected, locked, onClick, isCommander, commanderLabel,
  // «Опора» (13.09, владелец): танк/саппорт на месте опоры (третий слот)
  // усиливает себя и командира — своя метка на месте короны командира.
  isAide, aideLabel, aideHint,
}) {
  const r = String(rarity || hero.rarity || 'common').toLowerCase();
  const frame = FRAME[r] || 'frame_blue';
  const nm = name || hero.name || '';
  const pic = portrait || hero.portrait || hero.card || '/images/heroes/placeholder.png';
  const cls = classLabel || hero.class || hero.combatRole || '';
  const lvl = level ?? hero.level ?? 1;
  const st = stars ?? hero.stars ?? 1;
  // Конвенция AoB: база (1 звезда) = НИ ОДНОЙ заполненной; первое улучшение
  // заполняет первую звезду. filled = stars - 1 (как в StarRow).
  const filled = Math.max(0, (st || 1) - 1);
  const pIco = passiveIcon || hero?.passive?.icon || null;

  return (
    <div className={`ba-card ba-card--${r}${inTeam ? ' inplay' : ''}${selected ? ' selected' : ''}${locked ? ' ba-card--locked' : ''}`} onClick={onClick}>
      {/* Ленивая загрузка обязательна: карточка героя — полноразмерный арт
          (540×720, ~570 КБ), а в «Полной коллекции» их 54 — это ~30 МБ разом,
          отсюда долгое открытие вкладки. С lazy грузятся только видимые. */}
      <img className="pic" src={pic} alt={nm} loading="lazy" decoding="async" style={locked ? { filter: 'grayscale(1) brightness(.5)' } : undefined} onError={(e) => { e.target.onerror = null; e.target.src = fallbackPortrait || '/images/heroes/placeholder.png'; }} />
      {locked ? <div style={{ position: 'absolute', inset: 0, zIndex: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, color: '#cbd5e6', textShadow: '0 2px 4px #000' }}>🔒</div> : null}
      <img className="frame" src={`/images/battle-arena/ui/${frame}.png`} alt="" />
      {isCommander ? <div className="hcmd" title={commanderLabel || 'Commander'}>👑</div> : null}
      {isAide && !isCommander ? <div className="haide" title={aideHint || aideLabel}>🛡 {aideLabel}</div> : null}
      {cls ? <div className={`htag${isCommander ? ' htag--cmd' : ''}${isAide && !isCommander ? ' htag--aide' : ''}`}>{cls}</div> : null}
      {upgradable ? <div className="hbang">!</div> : null}
      {inTeam ? <div className="hassign">In Team</div> : null}
      {pIco ? <div className="hskill"><img src={pIco} alt="" onError={(e) => { e.target.style.display = 'none'; }} /></div> : null}
      <div className="hfoot">
        <div className="card-stats">Lv.{lvl}</div>
        <div className="cname">{nm}</div>
        <div className="cstars">
          {[1, 2, 3, 4, 5].map((i) => (
            <svg key={i} viewBox="0 0 24 24" className={i <= filled ? '' : 'empty'}><path d={STAR} /></svg>
          ))}
        </div>
      </div>
    </div>
  );
}
