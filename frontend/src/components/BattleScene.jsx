import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import BattleSprite from './BattleSprite';
import AnimatedSprite from './AnimatedSprite';
import {
  resolveEntryFx,
  isOffensiveEntry,
  STATUS_META,
  resolveBattleVfx,
  heroClassForAttacker,
  heroClassForUnit,
  resolveImpactMaterial,
  projectileDuration,
  isMeleeFx,
} from '../utils/battleEffects';
import {
  GroundFxLive,
  ProjectileLive,
  ImpactLive,
  SlashLive,
  ActionBadgeLive,
  StatusIconLive,
  GroundLineLive,
  RainStrikeLive,
  ImpactBurst2DLive,
  SheetFxLive,
} from './BattleFxLive';
import { BATTLE_ARENA_VFX, BATTLE_ARENA_VFX_FPS, elementBurstVfx, statusVfxSheet } from '../data/battleArenaVfx';
import BattleOutcomePanel from './BattleOutcomePanel';
import { outcomeModeLabel } from '../utils/battleOutcome';
import { entrySkillName, buildBattleNameResolver } from '../utils/battleLog';
import { heroBattleSpriteUrl, isBattleArtUrl, HERO_LOCAL, HEROES_CATALOG } from '../data/heroesCatalog';
import { heroCanCommand, COMMANDER_SLOT } from '../app/gameUiShared';
import { arenaLayoutStyle } from '../utils/battleArenaLayouts';
import { initVfx, playVfx, playVfxOnEach, playVfxTravel, playVfxDecal, playVfxFlash, playVfxGlow, configureVfx } from '../utils/vfx';
import { skillFxFor, basicAttackFx } from '../utils/battleVfxMap';
import './BattleScene.css';
import './vfx.css';

/**
 * Фон арены — плиты battle-arena (решение владельца: старые паки
 * /images/battle-bg/ из ротации боя убраны, сами файлы остаются на диске —
 * на них ссылаются sceneBackgrounds.js, worlds.js и backend asset-guard).
 * forest — дефолтный боевой фон, desert — второй. Механика выбора прежняя:
 * backend присылает battleMeta.backgroundTheme (тип боя/этаж/мир), клиент
 * мапит старые slug'и тем на одну из двух плит.
 */
const BATTLE_BG_VER = '28';
const BATTLE_BG_FALLBACK = 'forest';
const BATTLE_BG_THEMES = new Set(['forest', 'desert']);
/** Темы старой ротации, которые ложатся на песчаную плиту. */
const BATTLE_BG_DESERT_THEMES = new Set(['desert', 'pvp-desert', 'siege-ash', 'ruins']);
const BATTLE_BG_GROUND_LINE = {
  forest: '58%',
  desert: '58%',
};

const DEFAULT_BATTLE_BG = `/images/battle-arena/bg/${BATTLE_BG_FALLBACK}.webp`;
const MAX_GROUND_FX = 3;
const MAX_IMPACT_FX = 4;
const MAX_SHEET_FX = 6;

function pickBattleBg(theme, _seedKey) {
  const q = `?v=${BATTLE_BG_VER}`;
  const raw = String(theme || BATTLE_BG_FALLBACK);
  const slug = BATTLE_BG_THEMES.has(raw)
    ? raw
    : (BATTLE_BG_DESERT_THEMES.has(raw) ? 'desert' : BATTLE_BG_FALLBACK);
  const webp = `/images/battle-arena/bg/${slug}.webp${q}`;
  return { slug, theme: slug, jpg: webp, png: webp, webp, src: webp };
}
const ENEMY_ICONS = ['👹', '🐺', '💀'];

// P4.10: цвет числа урона по стихии атакующего (ключи — и emoji, и текст).
const ELEMENT_COLOR = {
  fire: '#ff6a2b', '🔥': '#ff6a2b', flame: '#ff6a2b', magma: '#ff6a2b',
  ice: '#5fd0ff', frost: '#5fd0ff', water: '#5fd0ff', '❄️': '#5fd0ff', '💧': '#5fd0ff',
  lightning: '#ffd93d', thunder: '#ffd93d', '⚡': '#ffd93d',
  wind: '#b8f7c0', air: '#b8f7c0', '🌪️': '#b8f7c0', '🌀': '#b8f7c0',
  earth: '#d0a86a', rock: '#d0a86a', '⛰️': '#d0a86a', '🪨': '#d0a86a',
  dark: '#b98cff', shadow: '#b98cff', void: '#b98cff', '🌑': '#b98cff', '🌌': '#b98cff',
  light: '#ffe9a8', holy: '#ffe9a8', '✨': '#ffe9a8', '☀️': '#ffe9a8',
  blood: '#ff4d6d', '🩸': '#ff4d6d',
  nature: '#7fdf6a', poison: '#7fdf6a', '🌿': '#7fdf6a', '☠️': '#7fdf6a',
};
function elementColorOf(unit) {
  if (!unit) return null;
  const raw = String(unit.element || unit.backendElement || unit.elementLabel || '').toLowerCase().trim();
  if (ELEMENT_COLOR[raw]) return ELEMENT_COLOR[raw];
  for (const key of Object.keys(ELEMENT_COLOR)) if (raw.includes(key)) return ELEMENT_COLOR[key];
  return null;
}

// Есть ли у обработчика навыка собственный «момент попадания» (hit/crit/пыль/кровь).
// Литералы имён эффектов переживают минификацию, так что чтение исходника надёжно.
const IMPACT_CACHE = new WeakMap();
function handlerHasImpact(fn) {
  if (typeof fn !== 'function') return false;
  if (IMPACT_CACHE.has(fn)) return IMPACT_CACHE.get(fn);
  const has = /['"](hit|crit|impact_dust|blood_spray)['"]/.test(String(fn));
  IMPACT_CACHE.set(fn, has);
  return has;
}

/**
 * Вид всплывающей цифры по типу удара.
 *
 * Кегли подняты (2.0.2): было 13–18px, на телефоне это читалось мелко, а крит
 * отличался от обычного удара всего на четыре пикселя — то есть не отличался.
 * Теперь разрыв заметный: обычный удар 19, крит 28, ульта 31. Размер и есть
 * главный сигнал «это был сильный удар», цвет работает вторым.
 */
export function classifyHit(entry) {
  // Ответ на уклонение (isRiposte в логе бэка): раньше не читался фронтом и
  // рендерился как обычная атака. Метка — иконка ↺ на числе урона, по образцу isCounter.
  if (entry.isRiposte && entry.kind !== 'dodge' && entry.kind !== 'heal') {
    return { color: '#7ec8ff', size: '20px', icon: '↺' };
  }
  if (entry.isCounter && entry.kind !== 'dodge' && entry.kind !== 'heal') {
    return { color: '#ff9d3d', size: '21px', icon: '🪨' };
  }
  switch (entry.kind) {
    case 'dodge':    return { color: '#9aa3ad', size: '16px', icon: '💨' };
    case 'crit':     return { color: '#ff6b1a', size: '28px', icon: '💥' };
    case 'heal':     return { color: '#6fcf97', size: '20px', icon: '💚' };
    case 'revive':   return { color: '#6fcf97', size: '20px', icon: '💚' };
    case 'regen':    return { color: '#6fcf97', size: '16px', icon: '💚' };
    case 'dot':
      // dotType от backend: яд — не «огонь»
      if (entry.dotType === 'poison') return { color: '#6fcf97', size: '16px', icon: '☠️' };
      if (entry.dotType === 'dot') return { color: '#b57bff', size: '16px', icon: '🩸' };
      return { color: '#ff7a2a', size: '16px', icon: '🔥' };
    case 'aoe':      return { color: hitColorOf(entry) || '#7b7bff', size: '21px', icon: '🌀' };
    case 'ultimate': return { color: hitColorOf(entry) || '#ff3355', size: '31px', icon: '🌟' };
    case 'power':    return { color: '#e0b040', size: '20px', icon: '⚡' };
    default:         return { color: hitColorOf(entry) || '#ff4444', size: '19px', icon: '' };
  }
}

/** Цвет удара по стихии атакующего (battle-arena HIT_COLOR): у героев нового
 * ростера — свой цвет по стихии; у остальных — прежний по типу события. */
const BA_HIT_COLOR = { fire: '#ff7a2a', ice: '#8fe3ff', lightning: '#ffe14a' };
// combatantId = `${side}-${uid|templateId|name}-${idx}`; у игроков uid случайный,
// поэтому резолвим по ИМЕНИ атакующего (в логе боя оно каталожное).
function hitColorOf(entry) {
  if (!entry) return null;
  let tpl = entry.attackerTemplateId || null;
  if (!tpl && entry.attacker) {
    const cat = (HEROES_CATALOG || []).find((h) => h.name === entry.attacker);
    tpl = cat?.templateId || null;
  }
  if (!tpl) return null;
  const key = HERO_LOCAL[tpl]?.elementKey;
  return key ? (BA_HIT_COLOR[key] || null) : null;
}

function isMountedHero(unit, heroesCatalog = []) {
  if (!unit?.templateId) return false;
  const cat = (heroesCatalog || []).find((h) => h.templateId === unit.templateId);
  return cat?.class === 'конница';
}

function portraitForName(name, heroesCatalog = [], heroAssets) {
  const cat = (heroesCatalog || []).find((h) => h.name === name);
  if (!cat?.templateId) return null;
  return heroBattleSpriteUrl(cat.templateId, heroAssets);
}

const MONSTER_BATTLE_ART_VERSION = '9';
// Арт гильд-босса приходит с бэка голым путём /images/alliance/boss/*, а SW
// кэширует /images/* CacheFirst на 30 дней — без cache-bust замена арта на
// проде не доезжала бы до игроков. Бампить при замене varkhan-battle-stance.
const BOSS_ART_VERSION = '1';
/* Арт монстра, нарисованный мордой ВЛЕВО, на стороне врагов зеркалить нельзя —
   иначе он стоит спиной к героям. Герои и право-смотрящие монстры флипаются.
   2.1.x: рядовые монстры (skeleton/ghost/bat и прочий классический бестиарий)
   удалены — пулы боёв теперь герои battle-arena, а оставшиеся боссы подземелья
   и мировые боссы нарисованы мордой вправо и флипаются штатно. Список пуст, но
   механизм оставлен как страховка для будущего лево-смотрящего арта. */
const MONSTER_ART_FACES_LEFT = new Set([]);

function unitFlipForSide(side, img) {
  if (side !== 'B') return false;
  // Гильд-босс — фронтальный арт, зеркалить нельзя.
  if (/\/alliance\/boss\//i.test(img || '')) return false;
  const m = /\/monsters\/battle-stance\/([a-z0-9_-]+)\./i.exec(img || '');
  if (m && MONSTER_ART_FACES_LEFT.has(m[1])) return false;
  return true;
}

function directMonsterBattleSprite(unit, meta) {
  const id = unit?.monsterId || meta?.monsterId || unit?.templateId || meta?.templateId;
  if (!id) return null;
  return `/images/monsters/battle-stance/${id}.webp?v=${MONSTER_BATTLE_ART_VERSION}`;
}

function portraitForUnit(unit, heroesCatalog, heroAssets, enemyMeta) {
  const meta = enemyMeta?.find((e) => (
    (unit.monsterId && e.monsterId === unit.monsterId)
    || (unit.templateId && e.templateId === unit.templateId)
    || e.name === unit.name
  ));
  if (unit.unitType === 'monster' || unit.monsterId || meta?.unitType === 'monster' || meta?.monsterId) {
    const direct = directMonsterBattleSprite(unit, meta);
    if (direct) return direct;
    if (isBattleArtUrl(unit.image)) return unit.image;
    if (isBattleArtUrl(meta?.image)) return meta.image;
    return '/images/heroes/placeholder.png';
  }
  // Гильд-босс и другие внекаталожные юниты: сервер присылает готовый боевой
  // спрайт. Путь /images/alliance/boss/* не проходит isBattleArtUrl, поэтому без
  // этой ветки босс падал в portraitForName и рендерился пустой заглушкой.
  if (unit.isBoss || meta?.isBoss) {
    const bossImg = (typeof unit.image === 'string' && unit.image)
      || (typeof meta?.image === 'string' && meta.image)
      || null;
    if (bossImg) return bossImg.includes('?v=') ? bossImg : `${bossImg}?v=${BOSS_ART_VERSION}`;
  }
  if (unit.templateId) {
    const stance = heroBattleSpriteUrl(unit.templateId, heroAssets);
    if (stance && stance !== '/images/heroes/placeholder.png') return stance;
  }
  if (isBattleArtUrl(unit.image)) return unit.image;
  if (isBattleArtUrl(meta?.image)) return meta.image;
  return portraitForName(unit.name, heroesCatalog, heroAssets) || '/images/heroes/placeholder.png';
}

function battleRoleScaleClass(unit, heroesCatalog = []) {
  const cat = unit?.templateId
    ? (heroesCatalog || []).find((h) => h.templateId === unit.templateId)
    : null;
  const cls = String(cat?.class || unit?.role || '').toLowerCase();
  if (cls.includes('танк') || cls === 'tank') return 'tank';
  if (cls.includes('ассасин') || cls.includes('убий') || cls === 'assassin') return 'assassin';
  return null;
}

/**
 * Надгробие павшего — вместо пустоты в строю.
 *
 * Строй смыкается (живые перецентровываются), поэтому камень встаёт не туда,
 * где боец стоял при жизни, а в освободившийся слот с краю: он отвечает на
 * вопрос «я потерял кого-то или строй так и стоял», а не размечает могилу.
 *
 * Класс `--grave`, а НЕ `--empty`: у пустого слота стоит visibility: hidden, и
 * надгробие внутри него было невидимо в любом бою (баг 2.0.3).
 *
 * Картинка подставляется фоном; если ассет не загрузится, виден CSS-силуэт
 * камня (см. .battle-unit__grave) — экран не ломается ни в одном из случаев.
 */
function GraveSlot({ slotIndex, isMounted, name }) {
  const { t } = useI18n();
  return (
    <div
      className={`battle-unit-slot battle-unit-slot--${slotIndex}${isMounted ? ' battle-unit-slot--mounted' : ''} battle-unit-slot--grave`}
      data-slot={slotIndex}
    >
      <span className="battle-unit__grave" role="img" aria-label={t('battleScene.fallen', { name })} />
    </div>
  );
}

/**
 * Выбор листа battle-arena для юнита.
 *
 * Ульта (attackKind 'ultimate'/'super') → super-лист героя, обычный ход →
 * attack-лист, не атакует или one-shot проход уже завершён (finished) → idle.
 * Раньше attackKind никогда не был 'ultimate' (см. atkKind в цикле лога), поэтому
 * все 47 super-листов были мёртвым кодом, а loop=false замирал на последнем кадре.
 */
export function resolveUnitSheet(animSheets, { isAttacking, attackKind, finished } = {}) {
  if (!animSheets?.idle) return { sheet: null, oneShot: false, isSuper: false };
  const isSuper = !!isAttacking && (attackKind === 'ultimate' || attackKind === 'super') && !!animSheets.super;
  const wantsAction = !!isAttacking && !finished;
  const sheet = wantsAction ? (isSuper ? animSheets.super : (animSheets.attack || animSheets.idle)) : animSheets.idle;
  return { sheet, oneShot: wantsAction && sheet !== animSheets.idle, isSuper };
}

function BattleUnit({
  unitKey,
  name,
  weakTo,
  hp,
  maxHp,
  image,
  animSheets,
  icon,
  slotIndex,
  side,
  isAttacking,
  isHit,
  isHealing,
  attackKind,
  attackSeq,
  damages,
  flipSprite,
  isMounted,
  roleScale,
  unitStyle,
  isBossUnit,
  groundFx,
  groundCrack,
  statuses,
  impactFx,
  impactSlam,
  impactTier,
  impactBoss,
  attackPhase,
  hitMaterial,
  showSlash,
  sheetFx,
  isApproaching,
  isDead,
  hpPulse,
  cc,
  rage,
  isCommander,
}) {
  const { t } = useI18n();
  const slotClass = `battle-unit-slot battle-unit-slot--${slotIndex}${isMounted ? ' battle-unit-slot--mounted' : ''}`;
  // seq завершённого one-shot прохода (атаки/ульты): по onDone AnimatedSprite
  // возвращаем юнита в idle, не дожидаясь следующей записи лога. Каждый новый
  // ход имеет свой seq — повторная атака тем же kind пересоздаёт лист по key.
  const [finishedSeq, setFinishedSeq] = useState(null);

  if (isDead) return <GraveSlot slotIndex={slotIndex} isMounted={isMounted} name={name} />;

  const pct = Math.max(0, Math.min(100, maxHp ? (hp / maxHp) * 100 : 0));

  return (
    <div
      className={slotClass}
      data-combatant={name}
      data-vfxkey={unitKey}
      style={unitStyle}
    >
      {groundFx && <GroundFxLive type={groundFx} crack={groundCrack} />}
      <div
        className={[
          'battle-unit',
          `battle-unit--${side === 'A' ? 'ally' : 'enemy'}`,
          (isAttacking && !isApproaching) ? 'battle-unit--attacking' : '',
          attackPhase ? `battle-unit--phase-${attackPhase}` : '',
          isApproaching ? 'battle-unit--approach' : '',
          isHit ? 'battle-unit--hit' : '',
          isHealing ? 'battle-unit--healing' : '',
          statuses.some((s) => s.type === 'burn') ? 'battle-unit--burning' : '',
          statuses.some((s) => s.type === 'poison') ? 'battle-unit--poisoned' : '',
          cc === 'freeze' ? 'battle-unit--frozen' : '',
          cc === 'stun' ? 'battle-unit--stunned' : '',
          showSlash ? 'battle-unit--slash' : '',
        ].filter(Boolean).join(' ')}
      >
        {isCommander && <div className="battle-unit__cmd" title="Commander" aria-label="Commander">👑</div>}
        {isAttacking && attackKind && <ActionBadgeLive kind={attackKind} />}
        {statuses.length > 0 && (
          <div
            className={`battle-status-aura battle-status-aura--${statuses[0]?.type || 'buff'}`}
            aria-hidden
          />
        )}
        <div className={[
          'battle-unit__sprite-wrap',
          isMounted ? 'battle-unit__sprite-wrap--mounted' : '',
          roleScale === 'tank' ? 'battle-unit__sprite-wrap--role-tank' : '',
          roleScale === 'assassin' ? 'battle-unit__sprite-wrap--role-assassin' : '',
        ].filter(Boolean).join(' ')}>
          <div className={[
            'battle-unit__hp-wrap',
            hpPulse ? 'battle-unit__hp-wrap--pulse' : '',
            pct < 100 ? 'battle-unit__hp-wrap--damaged' : '',
            statuses.length > 0 ? 'battle-unit__hp-wrap--statuses' : '',
          ].filter(Boolean).join(' ')}>
            {statuses.length > 0 && (
              <div className="battle-status-row battle-unit__hp-statuses" aria-label={t('battleScene.statusesAria')}>
                {statuses.map((s) => {
                  const meta = STATUS_META[s.type] || { icon: '✦', labelKey: 'statusFx.fallback', color: '#fff', isDebuff: true };
                  return (
                    <StatusIconLive
                      key={`${s.type}-${s.appliedAt || 0}`}
                      type={s.type}
                      label={t(meta.labelKey || 'statusFx.fallback')}
                      isDebuff={meta.isDebuff}
                      isNew={s.isNew}
                    />
                  );
                })}
              </div>
            )}
            {/* 1.9.1: слабость монстра к классу героев — игрок должен видеть,
                каким составом сюда идти (урон «своего» класса выше на 35%). */}
            {weakTo && (
              <div className={`battle-unit__weak battle-unit__weak--${weakTo}`}>
                {t('weakness.short', { role: t(`synergy.class.${weakTo}`) })}
              </div>
            )}
            <div className="battle-unit__hp-bar">
              <div
                className={`battle-unit__hp-fill battle-unit__hp-fill--${side === 'A' ? 'ally' : 'enemy'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            {rage != null && !isDead && (
              <div className={`battle-unit__rage${rage >= 100 ? ' battle-unit__rage--full' : ''}`} aria-hidden>
                <div className="battle-unit__rage-fill" style={{ width: `${rage}%` }} />
              </div>
            )}
          </div>
          <div className="battle-unit__shadow" />
          <div className="battle-unit__ground-contact" aria-hidden />
          {animSheets?.idle ? (
            // Герой нового ростера: листы battle-arena — idle крутится всегда,
            // attack/super — один проход на своём ходу (hit-кадр совпадает с
            // таймингом урона из лога боя). key с attackSeq: повторная атака тем
            // же kind — это НОВЫЙ проход, лист перемонтируется и играет сначала.
            (() => {
              const finished = finishedSeq != null && finishedSeq === attackSeq;
              const { sheet, oneShot } = resolveUnitSheet(animSheets, { isAttacking, attackKind, finished });
              return (
                <AnimatedSprite
                  key={`${name}-${oneShot ? `act-${attackKind}-${attackSeq ?? 0}` : 'idle'}`}
                  src={sheet.src}
                  cols={sheet.cols}
                  rows={sheet.rows}
                  frames={sheet.frames}
                  fps={sheet.fps}
                  hit={sheet.hit ?? null}
                  loop={!oneShot}
                  flip={flipSprite}
                  alt={name}
                  fallbackSrc={image || null}
                  onDone={oneShot ? () => setFinishedSeq(attackSeq ?? 0) : null}
                />
              );
            })()
          ) : image ? (
            <BattleSprite
              src={image}
              alt={name}
              flip={flipSprite}
              isStance={image.includes('/battle-stance/')}
              isMonster={image.includes('/monsters/')}
              isBoss={isBossUnit}
            />
          ) : (
            <span className="battle-unit__icon">{icon}</span>
          )}
          {damages.map((d) => (
            <span
              key={d.id}
              className={`battle-damage-float ${(d.kind === 'heal' || d.kind === 'regen' || d.kind === 'revive') ? 'battle-damage-float--heal' : ''} ${d.kind === 'dodge' ? 'battle-damage-float--dodge' : ''} ${d.kind === 'counter-tag' ? 'battle-damage-float--tag' : ''} ${d.kind === 'status-tag' ? 'battle-damage-float--status-tag' : ''}`}
              style={{
                color: d.color,
                fontSize: d.size,
                // Сдвиг веера: подставляется в анимацию всплытия.
                '--dmg-drift': `${d.drift || 0}px`,
                '--dmg-lift': `${d.lift || 0}px`,
              }}
            >
              {d.text}
            </span>
          ))}
          {impactFx && (
            <div className={[
              impactTier ? `battle-impact-wrap--${impactTier}` : '',
              impactBoss ? 'battle-impact-wrap--boss' : '',
            ].filter(Boolean).join(' ')}>
              <ImpactLive type={hitMaterial || impactFx} slam={impactSlam} />
            </div>
          )}
          {showSlash && <SlashLive />}
          {sheetFx && (
            // key по id: новый лист того же имени перемонтирует canvas и
            // проигрывание начнётся с первого кадра.
            <SheetFxLive key={sheetFx.id} name={sheetFx.name} scale={sheetFx.scale} />
          )}
        </div>
      </div>
    </div>
  );
}

const TEAM_SLOTS = 3;

function renderTeamSlots(team, side, hpMap, heroesCatalog, heroAssets, ctx, enemyMeta) {
  // «Смыкание рядов»: живые юниты занимают компактные, центрированные слоты,
  // чтобы после гибели соседей строй не рвался и атаки шли по оставшимся, а не в пустоту.
  const units = (team || []).slice(0, TEAM_SLOTS);
  // Per-unit state (HP, damage floats, FX) is keyed by the unique combatantId so
  // two same-named units on a side never collide. Fall back to name for older logs.
  const keyOf = (h) => h.combatantId || h.name;
  // Командир стороны — зеркало backend/commander.js: в отряде со строем это
  // маг или атакер НА МЕСТЕ КОМАНДИРА (средний слот); танк или саппорт там
  // командиром не становится — корона не рисуется. У отрядов без разметки
  // строя (враги PvE) — прежнее правило: ближайший к первому слоту атакующий.
  // Считаем на клиенте: метка бойца в бой не сериализуется.
  const roleOfUnit = (h) => {
    const cat = (heroesCatalog || []).find((c) => c.templateId === h.templateId);
    return String(h.combatRole || cat?.combatRole || h.role || '').toLowerCase();
  };
  const hasFormation = units.some((h) => Number.isFinite(h.formationSlot));
  const commanderUnit = hasFormation
    ? (units.find((h) => h.formationSlot === COMMANDER_SLOT && heroCanCommand(roleOfUnit(h))) || null)
    : ([...units]
      .filter((h) => heroCanCommand(roleOfUnit(h)))
      .sort((x, y) => (Number.isFinite(x.formationSlot) ? x.formationSlot : 99)
        - (Number.isFinite(y.formationSlot) ? y.formationSlot : 99))[0] || null);
  const commanderKey = commanderUnit ? keyOf(commanderUnit) : null;
  const hpOf = (h) => (hpMap[keyOf(h)] ?? h.maxHp);
  const living = units.filter((h) => hpOf(h) > 0);

  // Центр строя — СТРОГО по formationSlot с сервера (formation.js решает
  // исход боя реальным строем игрока: слот 0 = передний). Раньше клиент сам
  // гадал "фронт" по роли "танк"/среднему живому (frontlineOf в combat-engine
  // — это фолбэк сервера ДЛЯ ВРАГОВ БЕЗ РАЗМЕТКИ, не правило для игрока) —
  // если во фронт ставили не-танка, на экране он стоял не там, где реально
  // принимал удары.
  //
  // hasFormationInfo=false — отряд без разметки строя (PvE-враги без
  // formationSlot, старые бои до этого поля): остаёмся на прежней эвристике,
  // чтобы ничего не сломать для них.
  const hasFormationInfo = units.some((h) => Number.isFinite(h.formationSlot));
  let front;
  if (hasFormationInfo) {
    // Пока жив передний — фронт он. Если пал, "фронтом" визуально становится
    // ближайший по слоту среди живых — то же правило смыкания строя, что и
    // на сервере (formation.js: pickByFormation, "строй сомкнулся: тыл
    // становится передним").
    front = living.reduce((best, h) => {
      if (!Number.isFinite(h.formationSlot)) return best;
      if (!best) return h;
      return h.formationSlot < best.formationSlot ? h : best;
    }, null);
  } else {
    const tanks = living.filter((h) => battleRoleScaleClass(h, heroesCatalog) === 'tank');
    front = tanks.length
      ? tanks.reduce((best, h) => (hpOf(h) > hpOf(best) ? h : best), tanks[0])
      : null;
  }
  const ordered = front ? living.filter((h) => h !== front) : [...living];
  if (front) ordered.splice(Math.floor(living.length / 2), 0, front);

  const startSlot = Math.floor((TEAM_SLOTS - living.length) / 2);
  const slotByKey = {};
  ordered.forEach((h, i) => { slotByKey[keyOf(h)] = startSlot + i; });

  // Павшие раскладываются по слотам, которые освободило смыкание рядов.
  // Без этого шага мёртвые отсеивались вместе с `living` и до рендера не
  // доходили вовсе — надгробие не появлялось ни в одном бою (2.0.3).
  const takenSlots = new Set(Object.values(slotByKey));
  const freeSlots = Array.from({ length: TEAM_SLOTS }, (_, i) => i).filter((i) => !takenSlots.has(i));
  const graveBySlot = {};
  units
    .filter((h) => hpOf(h) <= 0)
    .forEach((h, i) => {
      if (freeSlots[i] != null) graveBySlot[freeSlots[i]] = h;
    });

  return Array.from({ length: TEAM_SLOTS }, (_, renderIndex) => {
    const h = ordered.find((u) => slotByKey[keyOf(u)] === renderIndex);
    if (!h) {
      const grave = graveBySlot[renderIndex];
      if (grave) {
        return (
          <GraveSlot
            key={`${side}-grave-${keyOf(grave)}`}
            slotIndex={renderIndex}
            isMounted={isMountedHero(grave, heroesCatalog)}
            name={ctx.displayNameFor ? ctx.displayNameFor(grave) : grave.name}
          />
        );
      }
      return (
        <div
          key={`${side}-empty-${renderIndex}`}
          className={`battle-unit-slot battle-unit-slot--${renderIndex} battle-unit-slot--empty`}
          aria-hidden
        />
      );
    }
    const slotIndex = renderIndex;
    const unitKey = keyOf(h);
    const curHp = hpMap[unitKey] ?? h.maxHp;
    const meta = side === 'B' ? enemyMeta : null;
    const img = portraitForUnit(h, heroesCatalog, heroAssets, meta);
    // Анимированные листы battle-arena у героя (если он из нового ростера).
    const animSheets = h.templateId ? (HERO_LOCAL[h.templateId]?.animatedSheets || null) : null;
    // Слабость приходит в battleMeta.enemies — сопоставляем по имени/шаблону.
    const enemyRow = meta?.find((e) => e.templateId === (h.templateId || h.monsterId) || e.name === h.name);
    const roleScale = battleRoleScaleClass(h, heroesCatalog);
    const heroClass = heroClassForUnit(h.name, ctx.teamA, ctx.teamB, heroesCatalog);
    const hitMaterial = resolveImpactMaterial(heroClass, ctx.statusesFor(side, unitKey));
    // Ключ бойца для масштаба — по личности, не по слоту.
    const heroKey = h.templateId || h.monsterId || h.name;
    return (
      <BattleUnit
        key={unitKey}
        unitKey={`${side}-${unitKey}`}
        name={ctx.displayNameFor ? ctx.displayNameFor(h) : h.name}
        weakTo={side === 'B' ? (h.weakTo || enemyRow?.weakTo || null) : null}
        hp={curHp}
        maxHp={h.maxHp}
        image={img}
        animSheets={animSheets}
        icon={side === 'B' ? ENEMY_ICONS[slotIndex % ENEMY_ICONS.length] : undefined}
        slotIndex={slotIndex}
        side={side}
        isDead={curHp <= 0}
        isAttacking={ctx.active?.side === side && ctx.active.id === unitKey}
        attackKind={ctx.active?.side === side && ctx.active.id === unitKey ? ctx.active.kind : null}
        attackSeq={ctx.active?.side === side && ctx.active.id === unitKey ? ctx.active.seq : null}
        isHit={ctx.hit?.side === side && ctx.hit.id === unitKey}
        isHealing={ctx.healing?.side === side && ctx.healing.id === unitKey}
        damages={ctx.damagesFor(side, unitKey)}
        flipSprite={unitFlipForSide(side, img)}
        roleScale={roleScale}
        isBossUnit={!!h.isBoss}
        groundFx={ctx.groundFxFor(side, unitKey)}
        groundCrack={ctx.groundCrackFor(side, unitKey)}
        impactFx={ctx.impactFxFor(side, unitKey)}
        impactSlam={ctx.impactSlamFor(side, unitKey)}
        impactTier={ctx.impactTierFor(side, unitKey)}
        impactBoss={ctx.impactBossFor(side, unitKey)}
        attackPhase={ctx.attackPhaseFor(side, unitKey)}
        hitMaterial={hitMaterial}
        showSlash={ctx.slashFor(side, unitKey)}
        sheetFx={ctx.sheetFxFor ? ctx.sheetFxFor(side, unitKey) : null}
        isApproaching={ctx.approachFor(side, unitKey)}
        statuses={ctx.statusesFor(side, unitKey)}
        hpPulse={!!ctx.hpPulseFor?.(side, unitKey)}
        cc={ctx.ccFor?.(side, unitKey)}
        rage={ctx.rageFor?.(side, unitKey)}
        isMounted={isMountedHero(h, heroesCatalog)}
        unitStyle={ctx.styleFor?.(side, slotIndex, heroKey)}
        isCommander={commanderKey != null && unitKey === commanderKey}
      />
    );
  });
}
export default function BattleScene({
  battleResult,
  opponentName,
  onDone,
  onBackToArena,
  onNext,
  onRepeat,
  // Главное действие после поражения — не «дальше», а «усилить отряд»: тот же
  // бой без изменений в отряде кончится тем же.
  onUpgradeTeam,
  nextLabel,
  backLabel,
  extraResultInfo,
  outcomeContext,
  // Дефолты не косметика: без каталога heroesCatalog.find роняло весь бой, а
  // без fmt падала строка «сила отряда» — вкладка уходила в error boundary
  // (баг мирового босса, 1.9.16). Отсутствующий проп должен означать фолбэк,
  // а не падение всего раздела.
  heroesCatalog = [],
  heroAssets = {},
  fmt = (n) => String(Math.round(Number(n) || 0)),
  battleMeta,
}) {
  const { t } = useI18n();
  const BATTLE_SPEED_BASE = 0.4;
  const [speed, setSpeed] = useState(1);
  const [animIndex, setAnimIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  // ── Раскладка сцены боя (вшитые постоянные значения) ──
  // Позиция — по слоту `${side}-${slotIndex}`; масштаб — по конкретному бойцу.
  const BATTLE_POS = {
    'A-1': { dx: 58, dy: -11 },
    'B-1': { dx: -21, dy: -7 },
    'B-2': { dx: 0, dy: -1 },
  };
  // Пусто: прежние множители (mawborn 1.2, beast/scorpion 1.1) компенсировали
  // зажим широких спрайтов по ширине контейнера. После нормализации по высоте
  // (max-width: none в BattleScene.css) все бойцы одного роста без поправок.
  const BATTLE_SCALE = {};
  const sceneUnitStyle = (side, slotIndex, heroKey) => {
    const p = BATTLE_POS[`${side}-${slotIndex}`];
    const s = BATTLE_SCALE[heroKey];
    if (!p && !s) return undefined;
    const dx = p?.dx || 0;
    const dy = p?.dy || 0;
    const scale = s || 1;
    return { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, transformOrigin: 'bottom center' };
  };
  const [hpA, setHpA] = useState({});
  const [hpB, setHpB] = useState({});
  const [currentRound, setCurrentRound] = useState(1);
  const [damageNumbers, setDamageNumbers] = useState([]);
  const [active, setActive] = useState(null);
  const [hit, setHit] = useState(null);
  const [healing, setHealing] = useState(null);
  const [shake, setShake] = useState(false);
  const [skillFlash, setSkillFlash] = useState(null);
  const [unitStatuses, setUnitStatuses] = useState({});
  const [groundFxMap, setGroundFxMap] = useState({});
  const [impactFxMap, setImpactFxMap] = useState({});
  const [slashMap, setSlashMap] = useState({});
  // One-shot VFX-листы battle-arena поверх юнита (лечение/щит/бафф/дебафф/
  // воскрешение/вспышка попадания). Ключ — targetKey, один лист на юнита.
  const [sheetFxMap, setSheetFxMap] = useState({});
  const [projectile, setProjectile] = useState(null);
  const [lineFx, setLineFx] = useState(null);
  const [rainFx, setRainFx] = useState(null);
  const [telegraphFx, setTelegraphFx] = useState(null);
  const [burst2dFx, setBurst2dFx] = useState(null);
  const [cameraZoom, setCameraZoom] = useState(false);
  const [hitStop, setHitStop] = useState(false);
  const [comboFx, setComboFx] = useState(null);
  const [fxQuality, setFxQuality] = useState(() => {
    try {
      const raw = localStorage.getItem('aob_fx_quality');
      const migrated = localStorage.getItem('aob_fx_quality_v3');
      if (!migrated) {
        localStorage.setItem('aob_fx_quality_v3', '1');
        // Миграция v3 (заменяет v2): принудительного апгрейда low→high больше нет.
        // v2 однократно возвращала ВСЕХ на high — игрок, САМ выбравший Low под
        // слабый телефон, молча терял свой выбор и получал просадку FPS в каждом
        // бою. Теперь апгрейдим только НЕОПРЕДЕЛИВШИХСЯ: сохранённого значения нет
        // вообще (новый/старый клиент без выбора) → ставим high как дефолт игры.
        // Явное 'low'/'medium'/'high' — это выбор игрока, уважаем как есть.
        // Обратную совместимость (кого v2 уже перекинул с low на high) восстановить
        // нельзя: старое значение перезаписано, маркера «сам выбрал» не велось.
        if (!raw) {
          localStorage.setItem('aob_fx_quality', 'high');
          return 'high';
        }
      }
      if (raw === 'low' || raw === 'medium' || raw === 'high') return raw;
    } catch {
      /* ignore */
    }
    return 'high';
  });
  const [ultimateSceneClass, setUltimateSceneClass] = useState(null);
  const [attackPhase, setAttackPhase] = useState({ side: null, id: null, phase: null });
  const [approachMotion, setApproachMotion] = useState({ side: null, id: null });
  const [bossCameraSide, setBossCameraSide] = useState(null);
  const [hpPulseKeys, setHpPulseKeys] = useState({});

  /**
   * Доля здоровья команды для полос в шапке боя.
   *
   * Считается СУММОЙ по живым и павшим: пока сумма max не изменится, полоса
   * честно показывает, сколько отряда осталось. Отдельного источника правды
   * заводить нельзя — hpA/hpB и так обновляются на каждом ударе из лога.
   */
  const teamHpPct = useMemo(() => {
    const pct = (list, hp) => {
      if (!Array.isArray(list) || !list.length) return 100;
      let max = 0;
      let cur = 0;
      for (const h of list) {
        const id = h.combatantId || h.name;
        max += Number(h.maxHp) || 0;
        cur += Math.max(0, Number(hp?.[id] ?? h.maxHp) || 0);
      }
      if (max <= 0) return 100;
      return Math.max(0, Math.min(100, Math.round((cur / max) * 100)));
    };
    return {
      a: pct(battleResult?.teamAResult, hpA),
      b: pct(battleResult?.teamBResult, hpB),
    };
  }, [battleResult, hpA, hpB]);
  const [ccKeys, setCcKeys] = useState({}); // юниты под контролем (freeze/stun) — визуал «не двигается»
  const [rageMap, setRageMap] = useState({}); // P1.2: заряд ульты по юниту (0..100)
  const [ultimateGlow, setUltimateGlow] = useState(false);
  const [bgPack, setBgPack] = useState(() => pickBattleBg());
  const [bgTheme, setBgTheme] = useState('forest');
  const [bgSrc, setBgSrc] = useState(() => pickBattleBg().src);
  const dmgIdRef = useRef(0);
  const fxIdRef = useRef(0);
  const comboRef = useRef({ target: null, count: 0, round: 0 });
  const lastRoundRef = useRef(1);
  const lastAreaFxRef = useRef('');
  const arenaRef = useRef(null);
  const arenaMeasureRef = useRef(null);

  // Таймеры сцены: все отложенные эффекты идут через schedule(), чтобы
  // clearScheduled() на размонтировании гасил их разом (а не только часть).
  // Объявлено ДО fireEntryVfx: её useCallback захватывает schedule в замыкание.
  const timerHandlesRef = useRef(new Set());

  const clearScheduled = useCallback(() => {
    timerHandlesRef.current.forEach((id) => clearTimeout(id));
    timerHandlesRef.current.clear();
  }, []);

  const schedule = useCallback((fn, ms) => {
    const id = setTimeout(() => {
      timerHandlesRef.current.delete(id);
      fn();
    }, ms);
    timerHandlesRef.current.add(id);
    return id;
  }, []);

  // ── VFX pack (aob-vfx-pack): overlay слой поверх арены. Строго аддитивно —
  // логика боя не меняется, эффекты рисуются рядом. Ошибка в VFX не ломает бой.
  useEffect(() => {
    if (arenaRef.current) initVfx(arenaRef.current);
  }, []);

  /**
   * One-shot VFX-лист battle-arena поверх юнита (реестр data/battleArenaVfx).
   * Один лист на юнита: новое событие заменяет висящее. Лист играет в реальном
   * времени (AnimatedSprite не знает про скорость боя), поэтому и ttl — без
   * деления на playbackSpeed. Размонтирование по таймеру — как у impactFxMap.
   */
  const pushSheetFx = useCallback((unitKey, name, { scale = 1 } = {}) => {
    if (fxQuality === 'low') return;
    const sheet = BATTLE_ARENA_VFX[name];
    if (!sheet || !unitKey) return;
    const id = ++fxIdRef.current;
    setSheetFxMap((prev) => {
      if (!prev[unitKey] && Object.keys(prev).length >= MAX_SHEET_FX) return prev;
      return { ...prev, [unitKey]: { name, id, scale } };
    });
    const ttl = ((sheet.frames || 1) / (sheet.fps || BATTLE_ARENA_VFX_FPS)) * 1000 + 120;
    schedule(() => {
      setSheetFxMap((prev) => {
        if (prev[unitKey]?.id !== id) return prev;
        const next = { ...prev };
        delete next[unitKey];
        return next;
      });
    }, ttl);
  }, [fxQuality, schedule]);

  const fireEntryVfx = useCallback((entry, meta) => {
    try {
      const arena = arenaRef.current;
      if (!arena) return;
      const { attackerSide, attackerId, targetSide, targetId, offensive, crit, melee } = meta;
      const durScale = meta.durScale || 1;
      // Эффекты живут дольше и крупнее на медленном 1× — чтобы всё было видно.
      configureVfx({ durScale, sizeScale: meta.sizeScale || 1 });
      // Целимся в СПРАЙТ существа (не во весь слот со шкалой HP сверху), иначе
      // эффект висит выше тела монстра.
      const spriteOf = (slot) => (slot ? (slot.querySelector('.battle-sprite-img') || slot) : null);
      const byKey = (key) => {
        const els = arena.querySelectorAll('[data-vfxkey]');
        for (const el of els) if (el.dataset.vfxkey === key) return spriteOf(el);
        return null;
      };
      const sideEls = (side) => Array.from(arena.querySelectorAll(`[data-vfxkey^="${side}-"]`))
        .map(spriteOf).filter(Boolean);
      const areaFor = (side) => (side === 'A' ? { x: 28, y: 52 } : { x: 72, y: 52 });
      const ctx = {
        self: byKey(`${attackerSide}-${attackerId}`),
        target: byKey(`${targetSide}-${targetId}`),
        enemies: sideEls(targetSide),
        allies: sideEls(attackerSide),
        areaEnemy: areaFor(targetSide),
        areaAlly: areaFor(attackerSide),
        flip: attackerSide === 'B',
        fx: (name, t, opts) => playVfx(name, t, opts),
        each: (name, els, opts, ms) => playVfxOnEach(name, els, opts, (ms || 110) * durScale),
        // Через schedule(), а не голый setTimeout: таймер попадает в общий
        // реестр сцены и гасится clearScheduled() при размонтировании.
        delay: (ms, fn) => schedule(() => { try { fn(); } catch { /* vfx-safe */ } }, ms * durScale),
        // P1: снаряд летит ОТ атакующего К цели (fallback — обычный fx на цели).
        travel: (name, opts) => (byKey(`${attackerSide}-${attackerId}`) && byKey(`${targetSide}-${targetId}`)
          ? playVfxTravel(name, byKey(`${attackerSide}-${attackerId}`), byKey(`${targetSide}-${targetId}`), opts)
          : playVfx(name, byKey(`${targetSide}-${targetId}`), opts)),
        // P3: наземный след у ног цели.
        decal: (kind, opts) => playVfxDecal(byKey(`${targetSide}-${targetId}`), { kind, ...(opts || {}) }),
      };
      // P3: на любой наступательный удар — короткий след у ног цели, по стихии.
      if (offensive && !meta.deathPoint) {
        const el = String(meta.element || '').toLowerCase();
        const decalKind = /ice|frost|water|snow/.test(el) ? 'ice'
          : /fire|flame|burn|magma|lava/.test(el) ? 'scorch'
            : crit ? 'crater' : 'scorch';
        ctx.decal(decalKind, { size: crit ? 120 : 92 });
        // #2: локальный свет от удара по стихии — «вспышка осветила цель».
        playVfxGlow(ctx.target, { color: meta.elementColor || 'rgba(255,175,110,.5)', size: crit ? 240 : 175 });
      }
      // P5: динамический свет — вспышка арены на крите/ульте.
      if (entry.kind === 'ultimate' || entry.isUltimate) playVfxFlash({ color: 'rgba(255,95,115,.26)', duration: 200 });
      else if (crit) playVfxFlash({ color: 'rgba(255,190,110,.2)', duration: 150 });
      // Cleanse: вспышка очищения на каждом очищенном юните (fx_cleanse был мёртвым).
      (entry.appliedStatuses || []).filter((s) => s.type === 'cleanse').forEach((s) => {
        const el = byKey(`${s.targetSide || targetSide}-${s.targetId || s.target}`);
        if (el) ctx.fx('cleanse', el, { size: 150 });
      });
      // Dispel: та же вспышка очищения на юните, с которого сняли баффы.
      (entry.appliedStatuses || []).filter((s) => s.type === 'dispel').forEach((s) => {
        const el = byKey(`${s.targetSide || targetSide}-${s.targetId || s.target}`);
        if (el) ctx.fx('cleanse', el, { size: 150 });
      });
      if (entry.dispelledBuffs && ctx.target) ctx.fx('cleanse', ctx.target, { size: 150 });
      // Гибель цели — эффект смерти СРАЗУ (мгновенно вместо исчезнувшего юнита),
      // в сохранённой точке. v4: + душа отлетает вверх и кровавый след на земле.
      if (meta.deathPoint) {
        ctx.fx('death', meta.deathPoint, { size: 210 });
        ctx.fx('death_soul', meta.deathPoint, { size: 200 });
        ctx.fx('decal_blood', { x: meta.deathPoint.x, y: Math.min(96, meta.deathPoint.y + 6) }, { size: 130 });
      }
      // v4: уклонение — смаз-силуэт на цели вместо тишины.
      if (entry.kind === 'dodge') { ctx.fx('dodge_blur', ctx.target, { flip: !ctx.flip }); return; }
      // v4: обычное лечение/реген без своего скилл-обработчика — вспышка/аура.
      if (!skillFxFor(entry.skillName)) {
        if (entry.kind === 'heal') { ctx.fx('heal_burst', ctx.target, { size: 180 }); return; }
        if (entry.kind === 'regen') { ctx.fx('regen_aura', ctx.target, { size: 130 }); return; }
      }

      const handler = skillFxFor(entry.skillName);
      if (handler) {
        handler(ctx);
        // Стабилизация редкостей: у низкоредких (пак v4) каждый навык заканчивается
        // «моментом попадания» — оттого они читаются реалистичнее. У части L/E/M
        // обработчиков его нет (писались до v4). Добираем добивку централизованно.
        if (offensive && !meta.deathPoint) {
          ctx.delay(175, () => ctx.fx('impact_dust', ctx.target, { size: crit ? 130 : 105 }));
          if (!handlerHasImpact(handler)) {
            ctx.delay(165, () => {
              ctx.fx('hit', ctx.target, { size: crit ? 105 : 90 });
              if (crit) ctx.fx('crit', ctx.target, { size: 130 });
            });
          }
        }
        return;
      }
      // Монстр-навык (нет в паке): телеграф-предупреждение → удар.
      if (meta.monster && meta.skill) {
        if (offensive) {
          ctx.fx('telegraph', ctx.target, { size: 220 }); // красная зона перед ударом
          ctx.delay(320, () => {
            ctx.fx('hit', ctx.target, { size: 170 });
            if (crit) ctx.fx('crit', ctx.target, { size: 150 });
          });
        } else {
          ctx.fx('rage_aura', ctx.self, { size: 190 });
        }
        return;
      }
      if (offensive) basicAttackFx(ctx, { crit, heroClass: meta.heroClass, element: meta.element, heroId: meta.heroId });
    } catch { /* VFX must never break the fight */ }
  }, [schedule]);

  // --dash-x: дистанция рывка ближника до врага (ширина арены минус колонки и спрайты)
  useEffect(() => {
    const el = arenaMeasureRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const applyDash = () => {
      const w = el.clientWidth || 0;
      const dash = Math.max(72, Math.round(w * 0.56));
      el.style.setProperty('--dash-x', `${dash}px`);
    };
    applyDash();
    const ro = new ResizeObserver(applyDash);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const audioCtxRef = useRef(null);
  const sfxGainRef = useRef(null);
  const sfxBusFilterRef = useRef(null);
  const sfxReverbRef = useRef(null);
  const sfxReverbGainRef = useRef(null);
  const noiseBufferRef = useRef(null);
  const duckedAudioRef = useRef(new Map());
  const duckDepthRef = useRef(0);
  const duckRestoreTimerRef = useRef(null);

  const isPvp = !!opponentName;

  /**
   * Масштаб арены.
   *
   * Вьюпорт больше не фикс-кадр 470×625 — он растянут на весь экран (см. CSS),
   * поэтому вписывать его в сцену через scale не нужно: раскладка сторон и
   * слотов задана в процентах и тянется сама. Переменную --arena-scale держим
   * равной 1 — на неё завязаны отдельные размеры внутри арены, и убирать её
   * значило бы править их все разом.
   */
  useEffect(() => {
    const viewport = arenaRef.current;
    if (!viewport) return undefined;
    viewport.style.setProperty('--arena-scale', '1');
    return undefined;
  }, [battleResult]);

  useEffect(() => {
    if (!battleResult) return;
    clearScheduled();
    const initA = {};
    const initB = {};
    battleResult.teamAResult.forEach((h) => { initA[h.combatantId || h.name] = h.maxHp; });
    battleResult.teamBResult.forEach((h) => { initB[h.combatantId || h.name] = h.maxHp; });
    setHpA(initA);
    setHpB(initB);
    setAnimIndex(0);
    lastAreaFxRef.current = '';
    setIsPaused(false);
    setDamageNumbers([]);
    setActive(null);
    setHit(null);
    setHealing(null);
    setSkillFlash(null);
    setUnitStatuses({});
    setGroundFxMap({});
    setImpactFxMap({});
    setSlashMap({});
    setSheetFxMap({});
    setProjectile(null);
    setLineFx(null);
    setRainFx(null);
    setTelegraphFx(null);
    setBurst2dFx(null);
    setCameraZoom(false);
    setHitStop(false);
    setComboFx(null);
    setUltimateSceneClass(null);
    setAttackPhase({ side: null, id: null, phase: null });
    setApproachMotion({ side: null, id: null });
    setBossCameraSide(null);
    setUltimateGlow(false);
    setHpPulseKeys({});
    setCcKeys({});
    setRageMap({});
    setCurrentRound(1);
    lastRoundRef.current = 1;
    const theme = battleMeta?.backgroundTheme
      || (isPvp ? 'pvp-castle' : 'forest');
    const pack = pickBattleBg(theme);
    setBgTheme(theme);
    setBgPack(pack);
    setBgSrc(pack.src);
  }, [battleResult, isPvp, battleMeta, clearScheduled]);

  useEffect(() => () => clearScheduled(), [clearScheduled]);

  useEffect(() => {
    localStorage.setItem('aob_fx_quality', fxQuality);
  }, [fxQuality]);

  const ensureAudio = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtxRef.current = new Ctx();
      const gain = audioCtxRef.current.createGain();
      const busFilter = audioCtxRef.current.createBiquadFilter();
      const reverb = audioCtxRef.current.createConvolver();
      const reverbGain = audioCtxRef.current.createGain();

      const irLen = Math.floor(audioCtxRef.current.sampleRate * 0.22);
      const ir = audioCtxRef.current.createBuffer(2, irLen, audioCtxRef.current.sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const chan = ir.getChannelData(ch);
        for (let i = 0; i < irLen; i += 1) {
          const decay = Math.pow(1 - (i / irLen), 2.2);
          chan[i] = (Math.random() * 2 - 1) * decay * 0.55;
        }
      }
      reverb.buffer = ir;
      const noiseLen = Math.max(1, Math.floor(audioCtxRef.current.sampleRate * 0.06));
      const noiseBuffer = audioCtxRef.current.createBuffer(1, noiseLen, audioCtxRef.current.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseData.length; i += 1) {
        noiseData[i] = (Math.random() * 2 - 1) * (1 - (i / noiseData.length));
      }
      busFilter.type = 'lowpass';
      busFilter.frequency.value = 16000;
      busFilter.Q.value = 0.7;
      gain.gain.value = 0.16;
      reverbGain.gain.value = 0.18;

      gain.connect(busFilter);
      gain.connect(reverbGain);
      reverbGain.connect(reverb);
      reverb.connect(busFilter);
      busFilter.connect(audioCtxRef.current.destination);
      sfxGainRef.current = gain;
      sfxBusFilterRef.current = busFilter;
      sfxReverbRef.current = reverb;
      sfxReverbGainRef.current = reverbGain;
      noiseBufferRef.current = noiseBuffer;
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const playHitSfx = useCallback((material = 'flesh', isBoss = false) => {
    if (fxQuality === 'low') return;
    const ctx = ensureAudio();
    if (!ctx || !sfxGainRef.current || !noiseBufferRef.current) return;
    const now = ctx.currentTime;
    const profile = (
      material === 'armor' ? { ring: 980, body: 140, noise: 0.18, ringQ: 10, tone: 'square' } :
      material === 'shielded' ? { ring: 760, body: 120, noise: 0.16, ringQ: 8, tone: 'sawtooth' } :
      material === 'frozen' ? { ring: 540, body: 110, noise: 0.15, ringQ: 7, tone: 'triangle' } :
      material === 'arcane' ? { ring: 430, body: 100, noise: 0.14, ringQ: 6, tone: 'triangle' } :
      { ring: 280, body: 90, noise: 0.12, ringQ: 4, tone: 'triangle' }
    );
    const hitGain = isBoss ? 1.25 : 1;

    // Low-end body "thump"
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(220, now);
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(profile.body, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(Math.max(48, profile.body * 0.6), now + 0.11);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.11 * hitGain, now + 0.006);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    bodyOsc.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    bodyGain.connect(sfxGainRef.current);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.17);

    // Material transient ring
    const ringOsc = ctx.createOscillator();
    const ringGain = ctx.createGain();
    const ringFilter = ctx.createBiquadFilter();
    ringFilter.type = 'bandpass';
    ringFilter.frequency.setValueAtTime(profile.ring, now);
    ringFilter.Q.setValueAtTime(profile.ringQ, now);
    ringOsc.type = profile.tone;
    ringOsc.frequency.setValueAtTime(profile.ring, now);
    ringOsc.frequency.exponentialRampToValueAtTime(Math.max(120, profile.ring * 0.56), now + 0.09);
    ringGain.gain.setValueAtTime(0.0001, now);
    ringGain.gain.exponentialRampToValueAtTime((material === 'flesh' ? 0.045 : 0.08) * hitGain, now + 0.004);
    ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    ringOsc.connect(ringFilter);
    ringFilter.connect(ringGain);
    ringGain.connect(sfxGainRef.current);
    ringOsc.start(now);
    ringOsc.stop(now + 0.14);

    // Short broadband attack (less "toy", more contact texture)
    const noise = ctx.createBufferSource();
    const noiseGain = ctx.createGain();
    const noiseFilter = ctx.createBiquadFilter();
    noise.buffer = noiseBufferRef.current;
    noiseFilter.type = material === 'flesh' ? 'lowpass' : 'highpass';
    noiseFilter.frequency.setValueAtTime(material === 'flesh' ? 950 : 1500, now);
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(profile.noise * hitGain, now + 0.002);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(sfxGainRef.current);
    noise.start(now);
    noise.stop(now + 0.065);
  }, [ensureAudio, fxQuality]);

  const duckExternalAudio = useCallback((amount = 0.45, ms = 340) => {
    if (typeof document === 'undefined') return;
    const audios = Array.from(document.querySelectorAll('audio')).filter((el) => el && !el.paused);
    if (!audios.length) return;
    if (duckDepthRef.current === 0) {
      duckedAudioRef.current.clear();
      audios.forEach((el) => {
        duckedAudioRef.current.set(el, Number.isFinite(el.volume) ? el.volume : 1);
      });
    }
    duckDepthRef.current += 1;
    audios.forEach((el) => {
      const base = duckedAudioRef.current.get(el);
      if (!Number.isFinite(base)) return;
      el.volume = Math.max(0.02, base * amount);
    });
    if (duckRestoreTimerRef.current) clearTimeout(duckRestoreTimerRef.current);
    duckRestoreTimerRef.current = schedule(() => {
      duckDepthRef.current = Math.max(0, duckDepthRef.current - 1);
      if (duckDepthRef.current > 0) return;
      duckedAudioRef.current.forEach((before, el) => {
        if (!el) return;
        el.volume = before;
      });
      duckedAudioRef.current.clear();
      duckRestoreTimerRef.current = null;
    }, ms);
  }, [schedule]);

  const playUltimateWhoosh = useCallback((isBoss = false) => {
    if (fxQuality === 'low') return;
    const ctx = ensureAudio();
    if (!ctx || !sfxGainRef.current) return;
    const now = ctx.currentTime;
    const whoosh = ctx.createBufferSource();
    const whooshLen = Math.max(1, Math.floor(ctx.sampleRate * 0.35));
    const whooshBuf = ctx.createBuffer(1, whooshLen, ctx.sampleRate);
    const data = whooshBuf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      const rise = i / data.length;
      data[i] = (Math.random() * 2 - 1) * (0.18 + rise * 0.82);
    }
    const hp = ctx.createBiquadFilter();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(220, now);
    hp.frequency.exponentialRampToValueAtTime(1200, now + 0.3);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(6800, now);
    lp.frequency.exponentialRampToValueAtTime(2400, now + 0.3);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(isBoss ? 0.14 : 0.1, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    whoosh.buffer = whooshBuf;
    whoosh.connect(hp);
    hp.connect(lp);
    lp.connect(gain);
    gain.connect(sfxGainRef.current);
    whoosh.start(now);
    whoosh.stop(now + 0.35);
  }, [ensureAudio, fxQuality]);

  const applyHitStopTone = useCallback((ms = 80, isHeavy = false) => {
    const ctx = ensureAudio();
    if (!ctx || !sfxBusFilterRef.current) return;
    const now = ctx.currentTime;
    const end = now + (ms / 1000);
    const cut = isHeavy ? 2200 : 3000;
    const reset = 16000;
    sfxBusFilterRef.current.frequency.cancelScheduledValues(now);
    sfxBusFilterRef.current.frequency.setValueAtTime(Math.max(1000, sfxBusFilterRef.current.frequency.value || reset), now);
    sfxBusFilterRef.current.frequency.exponentialRampToValueAtTime(cut, now + 0.015);
    sfxBusFilterRef.current.frequency.exponentialRampToValueAtTime(reset, end + 0.04);
  }, [ensureAudio]);

  useEffect(() => {
    const href = bgSrc || DEFAULT_BATTLE_BG;
    const img = new Image();
    img.decoding = 'async';
    img.src = href;
  }, [bgSrc]);

  const onBgError = useCallback(() => {
    setBgSrc((current) => {
      if (current === DEFAULT_BATTLE_BG) return current;
      return DEFAULT_BATTLE_BG;
    });
  }, []);

  useEffect(() => {
    if (!battleResult) return;
    if (isPaused) return undefined;
    const log = battleResult.log || [];
    const playbackSpeed = speed === 1 ? BATTLE_SPEED_BASE : speed;
    if (animIndex >= log.length) {
      // Финальную запись не гасим мгновенно: раньше active/hit сбрасывались в тот
      // же тик, что и последняя запись — у добивающей ульты не играли super-лист
      // и super-баннер (а добивание — самая частая ульта боя). Держим ход на
      // экране, пока one-shot лист доигрывает, потом чистим сами.
      const holdMs = 1400 / playbackSpeed;
      const holdTimer = schedule(() => {
        setActive(null);
        setHit(null);
        setHealing(null);
      }, holdMs);
      return () => {
        clearTimeout(holdTimer);
        timerHandlesRef.current.delete(holdTimer);
      };
    }

    const baseDelay = Math.max(280, Math.min(1800, 12000 / Math.max(1, log.length)));
    const delay = (baseDelay + (hitStop ? 70 : 0)) / playbackSpeed;

    const timer = schedule(() => {
      const entry = log[animIndex];
      const attackerSide = entry.attackerSide
        || (battleResult.teamAResult.some((h) => h.name === entry.attacker) ? 'A' : 'B');
      const attackerIsA = attackerSide === 'A';
      const targetSide = entry.targetSide || (attackerIsA ? 'B' : 'A');
      // Per-unit state keys use the unique combatantId (falls back to name for
      // older logs) so same-named units on a side never collide.
      const attackerId = entry.attackerId || entry.attacker;
      const targetId = entry.targetId || entry.target;
      const targetKey = `${targetSide}-${targetId}`;

      // Захват позиции цели ДО обновления HP: умирающий спрайт исчезнет из DOM,
      // поэтому эффект смерти играем в сохранённой точке (%, от оверлея).
      // DoT/reflect тоже могут убить — точка смерти нужна и им (анимации атаки
      // на себя при этом нет: isOffensiveEntry их исключает).
      const canKillEntry = isOffensiveEntry(entry) || entry.kind === 'dot' || entry.kind === 'reflect';
      let deathPoint = null;
      if (canKillEntry && entry.kind !== 'heal' && Number(entry.targetHpLeft) <= 0) {
        try {
          const arena = arenaRef.current;
          const overlay = arena && arena.querySelector(':scope > #vfx-overlay');
          if (arena && overlay) {
            let tEl = null;
            for (const el of arena.querySelectorAll('[data-vfxkey]')) {
              if (el.dataset.vfxkey === targetKey) { tEl = el.querySelector('.battle-sprite-img') || el; break; }
            }
            if (tEl) {
              const box = overlay.getBoundingClientRect();
              const r = tEl.getBoundingClientRect();
              if (r.width && box.width) {
                deathPoint = {
                  x: ((r.left - box.left + r.width / 2) / box.width) * 100,
                  y: ((r.top - box.top + r.height / 2) / box.height) * 100,
                };
              }
            }
          }
        } catch { /* ignore */ }
      }

      if (entry.round) {
        setCurrentRound(entry.round);
        if (entry.round > lastRoundRef.current) {
          lastRoundRef.current = entry.round;
          setUnitStatuses((prev) => {
            const next = {};
            Object.entries(prev).forEach(([key, list]) => {
              const filtered = list.filter((s) => s.expiresRound > entry.round);
              if (filtered.length) next[key] = filtered;
            });
            return next;
          });
        }
      }

      const offensive = isOffensiveEntry(entry);
      const isSkillAction = !!(entry.skillName && entry.skillName !== 'Доп. удар');
      const isBasicAttack = offensive && !isSkillAction;
      // Навык легендарки, у которого есть эффект в новом VFX-паке: гасим старые
      // визуальные эффекты (снаряд/слэш/земля/импакт/дождь), чтобы не дублировать.
      const packHandled = isSkillAction && !!skillFxFor(entry.skillName);
      // Монстр-атакующий: гасим его тяжёлые родные эффекты (как у легендарок) и
      // даём чистый эффект из пака. Определяем по спрайту в DOM (надёжнее, чем по
      // имени — имена монстров/навыков могут быть локализованы).
      const attackerIsMonster = (() => {
        try {
          const arena = arenaRef.current;
          if (!arena) return false;
          const key = `${attackerSide}-${attackerId}`;
          for (const el of arena.querySelectorAll('[data-vfxkey]')) {
            if (el.dataset.vfxkey === key) {
              const spr = el.querySelector('.battle-sprite-img');
              return !!(spr && String(spr.getAttribute('src') || '').includes('/monsters/'));
            }
          }
        } catch { /* ignore */ }
        return false;
      })();
      // Обычные удары тоже рисует пак (классовый снаряд/замах), поэтому глушим
      // родной снаряд/импакт и у них — чтобы не было двойного эффекта.
      const suppressLegacy = packHandled || attackerIsMonster || isBasicAttack;

      const fx = resolveEntryFx(entry);
      const fxType = fx.groundFx;
      const heroClass = heroClassForAttacker(
        entry.attacker,
        battleResult.teamAResult,
        battleResult.teamBResult,
        heroesCatalog,
      );
      const vfx = resolveBattleVfx(entry, heroClass);
      // Ближники (и монстры) без live-снаряда добегают до врага; дальники стреляют с места.
      const isMeleeBasic = isBasicAttack && !vfx.live;
      // 300 мс базового тайминга — контакт оружия после прохода. При скорости
      // ×1 это 750 мс: как в видео, сначала сближение, затем короткий удар.
      const meleeImpactDelay = isMeleeBasic ? 300 / playbackSpeed : 0;
      const runAtImpact = (callback) => {
        if (meleeImpactDelay > 0) schedule(callback, meleeImpactDelay);
        else callback();
      };

      runAtImpact(() => {
        if (targetSide === 'B') {
          setHpB((prev) => ({ ...prev, [targetId]: entry.targetHpLeft }));
        } else {
          setHpA((prev) => ({ ...prev, [targetId]: entry.targetHpLeft }));
        }
      });

      if (offensive || entry.kind === 'heal' || entry.kind === 'dot' || entry.kind === 'reflect') {
        runAtImpact(() => {
          setHpPulseKeys((prev) => ({ ...prev, [targetKey]: Date.now() }));
          schedule(() => {
            setHpPulseKeys((prev) => {
              const next = { ...prev };
              delete next[targetKey];
              return next;
            });
          }, 900 / playbackSpeed);
        });
      }

      if (offensive) {
        // Ульта приходит как kind 'ultimate' ИЛИ kind 'crit' + isUltimate (крит ульты).
        // Без ветки 'ultimate' atkKind никогда ей не становился: super-лист героя,
        // super-баннер и fx_nuke были мёртвы (attackKind ∈ skill/crit/attack).
        const isUltEntry = entry.kind === 'ultimate' || !!entry.isUltimate;
        const atkKind = isUltEntry ? 'ultimate' : (entry.skillName ? 'skill' : (entry.kind === 'crit' ? 'crit' : 'attack'));
        const atkSide = attackerIsA ? 'A' : 'B';
        setActive({ side: atkSide, id: attackerId, name: entry.attacker, kind: atkKind, skillName: entry.skillName || null, seq: animIndex });
        if (isMeleeBasic) {
          setHit(null);
          setAttackPhase({ side: null, id: null, phase: null });
          setApproachMotion({ side: atkSide, id: attackerId });
          schedule(() => setAttackPhase({ side: atkSide, id: attackerId, phase: 'windup' }), 235 / playbackSpeed);
          schedule(() => setAttackPhase({ side: atkSide, id: attackerId, phase: 'strike' }), 300 / playbackSpeed);
          schedule(() => setAttackPhase({ side: atkSide, id: attackerId, phase: 'recover' }), 380 / playbackSpeed);
          schedule(() => setAttackPhase({ side: null, id: null, phase: null }), 540 / playbackSpeed);
          schedule(() => setApproachMotion({ side: null, id: null }), 640 / playbackSpeed);
          schedule(() => setHit({ side: targetSide, id: targetId, name: entry.target }), meleeImpactDelay);
        } else {
          setAttackPhase({ side: atkSide, id: attackerId, phase: 'windup' });
          setApproachMotion({ side: null, id: null });
          schedule(() => setAttackPhase({ side: atkSide, id: attackerId, phase: 'strike' }), 90 / playbackSpeed);
          schedule(() => setAttackPhase({ side: atkSide, id: attackerId, phase: 'recover' }), 190 / playbackSpeed);
          schedule(() => setAttackPhase({ side: null, id: null, phase: null }), 320 / playbackSpeed);
          setHit({ side: targetSide, id: targetId, name: entry.target });
        }
        setHealing(null);
        const prevCombo = comboRef.current;
        const sameChain = prevCombo.target === targetKey && prevCombo.round === (entry.round || 0);
        const nextCombo = sameChain ? prevCombo.count + 1 : 1;
        comboRef.current = { target: targetKey, count: nextCombo, round: entry.round || 0 };
        if (nextCombo >= 3) {
          setComboFx({ targetKey, count: nextCombo, ts: Date.now() });
          schedule(() => setComboFx(null), 700 / playbackSpeed);
        }
      } else if (entry.kind === 'heal') {
        // Активный юнит — КАСТЕР (атакующий в записи хила), свечение — на цели.
        // Раньше «активным» становилась цель: хилер стоял без анимации.
        setActive({ side: attackerSide, id: attackerId, name: entry.attacker, kind: 'heal', seq: animIndex });
        setHit(null);
        setHealing({ side: targetSide, id: targetId, name: entry.target });
      } else {
        // Бафф/дебафф/прочее: кастер тоже действует — показываем его активным,
        // а не «никто не ходил».
        if (entry.kind === 'buff') {
          setActive({ side: attackerSide, id: attackerId, name: entry.attacker, kind: 'skill', seq: animIndex });
        } else {
          setActive(null);
        }
        setHit(null);
        setHealing(null);
        // Контроль: заморозка/оглушение — юнит пропускает ход. Помечаем визуально
        // (лёд/звёзды) на время пропуска, чтобы было видно «не двигается».
        if (entry.kind === 'skip' && (entry.statusApply === 'freeze' || entry.statusApply === 'stun')) {
          const ccType = entry.statusApply;
          setCcKeys((prev) => ({ ...prev, [targetKey]: ccType }));
          schedule(() => setCcKeys((prev) => {
            const next = { ...prev };
            delete next[targetKey];
            return next;
          }), 900 / playbackSpeed);
        }
      }

      // VFX-пак: рисуем эффект навыка/удара синхронно с моментом попадания.
      if (fxQuality !== 'low') {
        // Медленный бой → эффекты живут дольше (успеваем разглядеть).
        const vfxDurScale = Math.max(0.5, Math.min(2.8, 1 / playbackSpeed));
        const atkUnit = battleResult.teamAResult.find((h) => (h.combatantId || h.name) === attackerId)
          || battleResult.teamBResult.find((h) => (h.combatantId || h.name) === attackerId);
        schedule(() => fireEntryVfx(entry, {
          attackerSide,
          attackerId,
          targetSide,
          targetId,
          offensive,
          crit: entry.kind === 'crit',
          monster: attackerIsMonster,
          skill: isSkillAction,
          heroClass,
          heroId: atkUnit?.templateId || '',
          element: atkUnit?.element || '',
          elementColor: elementColorOf(atkUnit), // #2: цвет свечения от удара
          deathPoint,
          durScale: vfxDurScale,
          sizeScale: 1.0, // базовые размеры реестра уже подобраны; без раздувания
        }), isMeleeBasic ? meleeImpactDelay : 70 / playbackSpeed);
      }

      const hitInfo = classifyHit(entry);
      const dmgId = ++dmgIdRef.current;
      let text;
      let kind = entry.kind || 'hit';
      const dmgValue = Number(entry.damage) || 0;
      // Пропуск хода из-за контроля — показываем название контроля (❄️ Заморозка /
      // 💫 Оглушение), а не «-0».
      const skipMeta = kind === 'skip' ? STATUS_META[entry.statusApply] : null;
      // Знак — по фактическому изменению HP: лечение и регенерация приходят с
      // отрицательным damage (HP растёт) → «+значение» зелёным; урон и ожог/DoT —
      // положительный damage → «−значение». Так heal/regen всегда «+», ожог «−».
      if (kind === 'dodge') text = t('battleScene.miss');
      else if (kind === 'skip') text = skipMeta ? `${skipMeta.icon} ${t(skipMeta.labelKey)}` : (entry.skillName ? `⏱ ${entry.skillName}` : '⏱');
      else if (kind === 'revive') {
        // Воскрешение: damage=0, heal-часть — это востановленное HP цели (вставал из 0).
        // Числовой «-0» не показываем — только «+N HP», если есть что показать.
        text = Number(entry.targetHpLeft) > 0 ? `💚 +${Math.abs(Number(entry.targetHpLeft))}` : null;
      }
      else if (dmgValue < 0) text = `${hitInfo.icon ? `${hitInfo.icon} ` : ''}+${Math.abs(entry.damage)}`;
      else if (kind === 'reflect') text = `↺ -${entry.damage}`;
      else if (dmgValue === 0 && !offensive) {
        // Неуронное событие без числа (бафф и т.п.): «-0» красным — визуальный шум,
        // читается как удар. Для таких записей флоатер не создаём вовсе.
        text = null;
      }
      else text = hitInfo.icon ? `${hitInfo.icon} -${entry.damage}` : `-${entry.damage}`;

      // P4.10: обычный урон красим в цвет стихии атакующего (крит/ульта/контра/лечение
      // сохраняют свои акцентные цвета — они важнее).
      const atkUnitEl = battleResult.teamAResult.find((h) => (h.combatantId || h.name) === attackerId)
        || battleResult.teamBResult.find((h) => (h.combatantId || h.name) === attackerId);
      const elemColor = elementColorOf(atkUnitEl);
      const plainOffensive = offensive && Number(entry.damage) > 0 && !entry.isCounter
        && kind !== 'crit' && kind !== 'ultimate';

      // ── VFX-листы battle-arena (донор): one-shot спрайт поверх юнита.
      // Аддитивно к VFX-паку: лечение/воскрешение, ауры статусов и вспышка
      // попадания по стихии атакующего (крит/ульта — fx_nuke крупнее).
      if (fxQuality !== 'low') {
        if (kind === 'revive') {
          pushSheetFx(targetKey, 'fx_revive', { scale: 1.1 });
        } else if (entry.kind === 'heal') {
          runAtImpact(() => pushSheetFx(targetKey, 'fx_heal'));
        } else if (entry.kind === 'regen') {
          pushSheetFx(targetKey, 'fx_heal', { scale: 0.8 });
        }
        if (offensive && kind !== 'dodge' && kind !== 'revive') {
          const isUlt = kind === 'ultimate' || entry.isUltimate;
          const burst = (isUlt || kind === 'crit') ? 'fx_nuke' : elementBurstVfx(atkUnitEl?.element);
          const burstScale = isUlt ? 1.4 : (kind === 'crit' ? 1.2 : 1);
          runAtImpact(() => pushSheetFx(targetKey, burst, { scale: burstScale }));
        }
        // Применённые статусы: щит/усиление — своей аурой, дебафф — fx_debuffaura.
        const sheetStatusTargets = [];
        if (entry.statusApply && kind !== 'skip') {
          sheetStatusTargets.push({ type: entry.statusApply, side: targetSide, id: targetId });
        }
        (entry.appliedStatuses || []).forEach((s) => {
          // dispel — не статус на юните, а событие снятия (обрабатывается ниже,
          // зеркально cleanse): из листов-аур исключаем, как и cleanse.
          if (s.type && s.type !== 'cleanse' && s.type !== 'dispel') {
            sheetStatusTargets.push({ type: s.type, side: s.targetSide || targetSide, id: s.targetId || s.target });
          }
        });
        sheetStatusTargets.forEach((st) => {
          const sheetName = statusVfxSheet(st.type);
          if (sheetName) pushSheetFx(`${st.side}-${st.id}`, sheetName);
        });
      }

      // text === null — неуронное событие без числа (бафф/revive без heal-части):
      // флоатер не создаём вовсе, иначе над юнитом висел «-0» красным.
      if (text != null) {
        const float = {
          id: dmgId,
          unitKey: targetKey,
          text,
          color: skipMeta ? skipMeta.color : (plainOffensive && elemColor ? elemColor : hitInfo.color),
          size: hitInfo.size,
          kind,
        };
        runAtImpact(() => {
          setDamageNumbers((prev) => {
            /**
             * Веер серии: числа, висящие на ОДНОЙ цели, разводятся вбок и по высоте.
             *
             * Все цифры стартуют из одной точки над головой, и при быстрой серии
             * ударов они ложились друг на друга — вместо трёх чисел игрок видел
             * кашу. Считаем, сколько уже висит на этой цели, и сдвигаем новое:
             * знак чередуется (вправо-влево), шаг растёт с номером.
             */
            const onTarget = prev.filter((d) => d.unitKey === targetKey).length;
            const step = Math.min(onTarget, 4);
            const drift = step === 0 ? 0 : (step % 2 === 1 ? 1 : -1) * (10 + step * 7);
            return [...prev, { ...float, drift, lift: step * 9 }];
          });
          schedule(() => {
            setDamageNumbers((prev) => prev.filter((d) => d.id !== dmgId));
          }, 1000 / playbackSpeed);
        });
      }

      // P1.2: обновляем видимый заряд ульты обоих участников из записи боя.
      if (Number.isFinite(entry.attackerRage) || Number.isFinite(entry.targetRage)) {
        const aKey = `${attackerSide}-${attackerId}`;
        setRageMap((prev) => {
          const next = { ...prev };
          if (Number.isFinite(entry.attackerRage)) next[aKey] = entry.attackerRage;
          if (Number.isFinite(entry.targetRage)) next[targetKey] = entry.targetRage;
          return next;
        });
      }

      // Плашка ролевой контры. 1.9.44: стихийной ветки больше нет — владелец
      // убрал кольцо камень-ножницы-бумага, стихия влияет только через синергию
      // отряда, а она к отдельному удару не относится.
      if (offensive && Number(entry.damage) > 0 && entry.roleCounter) {
        const tagId = ++dmgIdRef.current;
        setDamageNumbers((prev) => [...prev, {
          id: tagId, unitKey: targetKey, text: t('battleScene.counter'),
          color: '#7ec8ff', size: '12px', kind: 'counter-tag',
        }]);
        schedule(() => setDamageNumbers((prev) => prev.filter((d) => d.id !== tagId)), 1150 / playbackSpeed);
      }

      // Эффект навыка: наложенный статус + длительность («❄️ Заморозка 2х», «🔥 Поджог 3х»,
      // «🐌 Замедление 2х»). Урон и лечение уже показаны числом выше.
      if (entry.statusApply && kind !== 'skip') {
        const sMeta = STATUS_META[entry.statusApply];
        if (sMeta) {
          // Фактическая длительность (после skillLevelScale на backend) — иконка
          // и «Nх» теперь совпадают с реальным сроком статуса.
          const dur = Number(entry.statusDurationApplied || entry.statusDuration) || 0;
          const sId = ++dmgIdRef.current;
          setDamageNumbers((prev) => [...prev, {
            id: sId, unitKey: targetKey,
            text: `${sMeta.icon} ${t(sMeta.labelKey)}${dur > 0 ? ` ${dur}${t('battleScene.turnsShort')}` : ''}`,
            color: sMeta.color, size: '11px', kind: 'status-tag',
          }]);
          schedule(() => setDamageNumbers((prev) => prev.filter((d) => d.id !== sId)), 1300 / playbackSpeed);
        }
      }

      if (entry.skillName) {
        // Урон/лечение навыка дублируем в верхнюю плашку — крупный эффект часто
        // перекрывает число над целью, а тут оно всегда читается «сверху».
        const flashDmg = offensive && Number(entry.damage) > 0 ? Number(entry.damage) : null;
        const flashHeal = entry.kind === 'heal' && Number(entry.damage) < 0 ? Math.abs(Number(entry.damage)) : null;
        setSkillFlash({ name: entrySkillName(entry, t), side: attackerIsA ? 'A' : 'B', dmg: flashDmg, heal: flashHeal });
        schedule(() => setSkillFlash(null), 700 / playbackSpeed);
      }

      const projDuration = projectileDuration(vfx, playbackSpeed);
      const impactDelay = vfx.live ? projDuration : 0;

      if (offensive && vfx.live && fxQuality !== 'low' && !suppressLegacy) {
        setProjectile({
          type: vfx.projectile || fxType,
          weapon: vfx.weapon,
          fromSide: attackerSide,
          multi: vfx.multi || 1,
          variant: vfx.impact,
          pattern: vfx.pattern || 'hit',
          hueShift: vfx.hueShift || 0,
          intensity: vfx.intensity || 1,
          scale: vfx.scale || 1,
        });
        schedule(() => setProjectile(null), projDuration + 80);
      } else {
        setProjectile(null);
      }

      if (isSkillAction && vfx.line && fxQuality !== 'low' && !suppressLegacy) {
        setLineFx({ type: vfx.line, side: targetSide, id: Date.now() + Math.random() });
        schedule(() => setLineFx(null), 520 / playbackSpeed);
      }

      const areaFxKey = `${entry.round}:${entry.attackerId || entry.attacker}:${entry.skillName}`;
      if (isSkillAction && vfx.rain && fxQuality !== 'low' && !suppressLegacy && lastAreaFxRef.current !== areaFxKey) {
        lastAreaFxRef.current = areaFxKey;
        setTelegraphFx({ side: targetSide, type: vfx.rain, id: Date.now() + Math.random() });
        schedule(() => setTelegraphFx(null), 220 / playbackSpeed);
        setRainFx({
          type: vfx.rain,
          side: targetSide,
          count: fxQuality === 'high' ? (vfx.multi || 4) : Math.min(3, vfx.multi || 3),
          id: Date.now() + Math.random(),
        });
        schedule(() => setRainFx(null), 920 / playbackSpeed);
      }

      if (isSkillAction && fxType && isMeleeFx(fxType) && offensive && !vfx.live && !suppressLegacy) {
        const slashId = ++fxIdRef.current;
        setSlashMap((prev) => ({ ...prev, [targetKey]: slashId }));
        schedule(() => {
          setSlashMap((prev) => {
            if (prev[targetKey] !== slashId) return prev;
            const next = { ...prev };
            delete next[targetKey];
            return next;
          });
        }, 500 / playbackSpeed);
      }

      if (isSkillAction && (fx.groundFx || vfx.crack) && !suppressLegacy) {
        const fxId = ++fxIdRef.current;
        const gType = fx.groundFx || (vfx.crack ? 'physical' : null);
        const showGround = () => {
          setGroundFxMap((prev) => {
            if (Object.keys(prev).length >= MAX_GROUND_FX) return prev;
            return {
              ...prev,
              [targetKey]: { type: gType, id: fxId, crack: vfx.crack },
            };
          });
          schedule(() => {
            setGroundFxMap((prev) => {
              if (prev[targetKey]?.id !== fxId) return prev;
              const next = { ...prev };
              delete next[targetKey];
              return next;
            });
          }, (vfx.crack ? 1400 : 1100) / playbackSpeed);
        };
        if (impactDelay > 0) schedule(showGround, impactDelay);
        else showGround();
      }

      const rawDamage = Math.max(0, Number(entry.damage || 0));
      const damageTier = rawDamage >= 1200 ? 'heavy' : rawDamage >= 450 ? 'mid' : 'light';
      const targetIsBoss = battleResult.teamAResult.concat(battleResult.teamBResult).some((h) => h.name === entry.target && h.isBoss);
      const targetHeroClass = heroClassForUnit(entry.target, battleResult.teamAResult, battleResult.teamBResult, heroesCatalog);
      const targetMaterial = resolveImpactMaterial(targetHeroClass, statusesFor(targetSide, entry.targetId || entry.target));

      if (isSkillAction && offensive && (fxType || vfx.impact) && !suppressLegacy) {
        const impactId = ++fxIdRef.current;
        const impactType = vfx.impact === 'slam' ? 'physical' : (vfx.impact || fxType || 'physical');
        const showImpact = () => {
          setImpactFxMap((prev) => {
            if (Object.keys(prev).length >= MAX_IMPACT_FX) return prev;
            return {
              ...prev,
              [targetKey]: {
                type: impactType,
                id: impactId,
                slam: vfx.impact === 'slam',
                tier: damageTier,
                boss: targetIsBoss,
              },
            };
          });
          schedule(() => {
            setImpactFxMap((prev) => {
              if (prev[targetKey]?.id !== impactId) return prev;
              const next = { ...prev };
              delete next[targetKey];
              return next;
            });
          }, (targetIsBoss ? 760 : (vfx.impact === 'slam' ? 620 : 480)) / playbackSpeed);
        };
        if (impactDelay > 0) schedule(showImpact, impactDelay);
        else showImpact();
      }

      if (fx.status && fx.duration > 0) {
        const appliedAt = Date.now();
        const statusTargets = (entry.appliedStatuses && entry.appliedStatuses.length)
          // dispel/cleanse — события снятия, а не статусы: без фильтра dispel
          // попадал в unitStatuses и рендерился ✦-пустышкой (нет STATUS_META-иконки).
          ? entry.appliedStatuses.filter((s) => s.type && s.type !== 'cleanse' && s.type !== 'dispel')
          : [{
            type: fx.status,
            target: entry.target,
            targetId: entry.targetId,
            targetSide: entry.targetSide,
            duration: entry.statusDurationApplied || fx.duration,
          }];
        setUnitStatuses((prev) => {
          let next = { ...prev };
          statusTargets.forEach((st) => {
            // Ключ по combatantId (как HP/урон), имя — только fallback для старых логов:
            // в PvP-зеркалках иконка иначе ложилась на одноимённого врага.
            const stId = st.targetId || st.target;
            const onA = battleResult.teamAResult.some((h) => (h.combatantId || h.name) === stId);
            const onB = battleResult.teamBResult.some((h) => (h.combatantId || h.name) === stId);
            const stSide = st.targetSide || st.side || entry.targetSide
              || (onA && !onB ? 'A' : (onB && !onA ? 'B' : targetSide));
            const key = `${stSide}-${stId}`;
            const dur = st.duration || fx.duration;
            const exp = (entry.round || currentRound) + dur;
            const existing = (next[key] || []).filter((s) => s.type !== st.type);
            next = {
              ...next,
              [key]: [...existing, { type: st.type, expiresRound: exp, appliedAt, isNew: true }],
            };
          });
          return next;
        });
        schedule(() => {
          setUnitStatuses((prev) => {
            const next = { ...prev };
            Object.keys(next).forEach((key) => {
              next[key] = (next[key] || []).map((s) =>
                (s.appliedAt === appliedAt ? { ...s, isNew: false } : s));
            });
            return next;
          });
        }, 800 / playbackSpeed);
      }

      // Cleanse: снятые дебаффы сразу пропадают с юнита (раньше иконки висели
      // до раунда истечения — очищение было невидимым).
      const cleansed = (entry.appliedStatuses || []).filter((s) => s.type === 'cleanse');
      if (cleansed.length) {
        setUnitStatuses((prev) => {
          let next = { ...prev };
          cleansed.forEach((s) => {
            const stId = s.targetId || s.target;
            const keys = [`${s.targetSide || 'A'}-${stId}`, `${s.targetSide === 'A' ? 'B' : 'A'}-${stId}`];
            keys.forEach((key) => {
              if (!next[key]) return;
              const filtered = next[key].filter((st) => !(STATUS_META[st.type]?.isDebuff));
              next = filtered.length ? { ...next, [key]: filtered } : (() => { const n = { ...next }; delete n[key]; return n; })();
            });
          });
          return next;
        });
      }

      // Dispel — зеркало cleanse: с цели снимаются ПОЛОЖИТЕЛЬНЫЕ статусы (баффы),
      // дебаффы остаются. Источники: appliedStatuses type 'dispel' (utility-навыки)
      // и entry.dispelledBuffs (dispel с удара, маркер бэкенда в записи хита).
      // Раньше снятые баффы продолжали висеть на юните до раунда истечения,
      // а сам dispel рендерился ✦-пустышкой без STATUS_META.
      const dispelTargets = (entry.appliedStatuses || []).filter((s) => s.type === 'dispel');
      if (entry.dispelledBuffs) dispelTargets.push({ targetId, targetSide });
      if (dispelTargets.length) {
        setUnitStatuses((prev) => {
          let next = { ...prev };
          dispelTargets.forEach((s) => {
            const stId = s.targetId || s.target || targetId;
            const keys = [`${s.targetSide || targetSide || 'A'}-${stId}`, `${(s.targetSide || targetSide) === 'A' ? 'B' : 'A'}-${stId}`];
            keys.forEach((key) => {
              if (!next[key]) return;
              const filtered = next[key].filter((st) => !!STATUS_META[st.type]?.isDebuff);
              next = filtered.length ? { ...next, [key]: filtered } : (() => { const n = { ...next }; delete n[key]; return n; })();
            });
          });
          return next;
        });
        // Понятный визуал снятия: флоатер-тег над целью (иконка + «Снятие усилений»).
        const dMeta = STATUS_META.dispel;
        if (dMeta) {
          dispelTargets.forEach((s) => {
            const key = `${s.targetSide || targetSide}-${s.targetId || s.target || targetId}`;
            const dId = ++dmgIdRef.current;
            setDamageNumbers((prev) => [...prev, {
              id: dId, unitKey: key,
              text: `${dMeta.icon} ${t(dMeta.labelKey)}`,
              color: dMeta.color, size: '11px', kind: 'status-tag',
            }]);
            schedule(() => setDamageNumbers((prev) => prev.filter((d) => d.id !== dId)), 1300 / playbackSpeed);
          });
        }
      }

      // Крит ультимейта приходит с kind 'crit' + isUltimate — кинематику сохраняем.
      if (kind === 'ultimate' || entry.isUltimate) {
        setUltimateGlow(true);
        schedule(() => setUltimateGlow(false), 600 / playbackSpeed);
        duckExternalAudio(0.38, Math.round(560 / playbackSpeed));
        playUltimateWhoosh(targetIsBoss);
        const uClass = String(heroClass || '').toLowerCase();
        const sceneClass = uClass.includes('tank') || uClass.includes('конница')
          ? 'battle-arena__board--ult-iron'
          : uClass.includes('mage') || uClass.includes('маг')
            ? 'battle-arena__board--ult-arcane'
            : uClass.includes('archer') || uClass.includes('лучник')
              ? 'battle-arena__board--ult-hunt'
              : 'battle-arena__board--ult-blood';
        if (!suppressLegacy) { // у легендарок пака свой эффект — не дублируем большой кинематик
          setUltimateSceneClass(sceneClass);
          schedule(() => setUltimateSceneClass(null), 620 / playbackSpeed);
        }
        if (fxQuality !== 'low') {
          setCameraZoom(true);
          schedule(() => setCameraZoom(false), 420 / playbackSpeed);
        }
      }

      if (isSkillAction && offensive && kind !== 'dodge') {
        playHitSfx(targetMaterial, targetIsBoss);
      }
      if (isSkillAction && offensive && fxQuality !== 'low' && !suppressLegacy) {
        const strongHit = kind === 'crit' || kind === 'ultimate' || damageTier === 'heavy' || targetIsBoss;
        if (strongHit) {
          const burstTone = kind === 'ultimate'
            ? 'ultimate'
            : (targetMaterial || vfx.impact || 'physical');
          // Вспышка — у самого бойца-цели (в % от .battle-field, как deathPoint
          // выше), а не у края арены. Проценты переживают CSS-масштаб сцены.
          let burstPoint = null;
          try {
            const arena = arenaRef.current;
            const field = arena && arena.querySelector('.battle-field');
            if (field) {
              let tEl = null;
              for (const el of arena.querySelectorAll('[data-vfxkey]')) {
                if (el.dataset.vfxkey === targetKey) { tEl = el.querySelector('.battle-sprite-img') || el; break; }
              }
              if (tEl) {
                const box = field.getBoundingClientRect();
                const r = tEl.getBoundingClientRect();
                if (r.width && box.width) {
                  burstPoint = {
                    x: ((r.left - box.left + r.width / 2) / box.width) * 100,
                    y: ((r.top - box.top + r.height * 0.55) / box.height) * 100,
                  };
                }
              }
            }
          } catch { /* ignore */ }
          setBurst2dFx({ side: targetSide === 'A' ? 'left' : 'right', tone: burstTone, point: burstPoint, id: Date.now() + Math.random() });
          schedule(() => setBurst2dFx(null), Math.round((strongHit ? 260 : 190) / playbackSpeed));
        }
      }

      if (offensive && targetIsBoss && fxQuality !== 'low') {
        setBossCameraSide(targetSide);
        schedule(() => setBossCameraSide(null), Math.round(520 / playbackSpeed));
      }

      if (kind === 'crit' || kind === 'ultimate' || entry.damage > 500 || vfx.crack) {
        setShake(true);
        const shakeMs = targetIsBoss ? 460 : (kind === 'ultimate' || vfx.crack ? 380 : 220);
        schedule(() => setShake(false), shakeMs);
        if (fxQuality !== 'low') {
          setHitStop(true);
          const hitStopMs = targetIsBoss ? 110 : (kind === 'ultimate' ? 90 : 55);
          applyHitStopTone(hitStopMs, targetIsBoss || damageTier === 'heavy' || kind === 'ultimate');
          schedule(() => setHitStop(false), hitStopMs / playbackSpeed);
        }
      }

      setAnimIndex((i) => i + 1);
    }, delay);

    return () => {
      clearTimeout(timer);
      timerHandlesRef.current.delete(timer);
    };
  }, [animIndex, battleResult, speed, currentRound, hitStop, fxQuality, heroesCatalog, playHitSfx, duckExternalAudio, playUltimateWhoosh, applyHitStopTone, schedule, isPaused, pushSheetFx]);

  if (!battleResult) return null;

  const playbackDone = animIndex >= (battleResult.log?.length || 0);

  // «Пропустить»: мгновенно доигрываем бой до финала — гасим таймеры и транзиентные
  // эффекты, проставляем финальные HP из лога и прыгаем к экрану результата.
  function skipToEnd() {
    const log = battleResult.log || [];
    clearScheduled();
    const finalA = {};
    const finalB = {};
    battleResult.teamAResult.forEach((h) => { finalA[h.combatantId || h.name] = h.maxHp; });
    battleResult.teamBResult.forEach((h) => { finalB[h.combatantId || h.name] = h.maxHp; });
    let lastRound = 1;
    for (const entry of log) {
      if (entry.round) lastRound = entry.round;
      if (!Number.isFinite(entry.targetHpLeft)) continue;
      const attackerSide = entry.attackerSide
        || (battleResult.teamAResult.some((h) => h.name === entry.attacker) ? 'A' : 'B');
      const targetSide = entry.targetSide || (attackerSide === 'A' ? 'B' : 'A');
      const targetId = entry.targetId || entry.target;
      if (targetSide === 'B') finalB[targetId] = entry.targetHpLeft;
      else finalA[targetId] = entry.targetHpLeft;
    }
    setHpA(finalA);
    setHpB(finalB);
    setCurrentRound(lastRound);
    // Отложенная очистка эффектов отменена вместе с таймерами — гасим вручную.
    setDamageNumbers([]); setActive(null); setHit(null); setHealing(null); setShake(false);
    setSkillFlash(null); setProjectile(null); setLineFx(null); setRainFx(null);
    setTelegraphFx(null); setBurst2dFx(null); setCameraZoom(false); setHitStop(false);
    setComboFx(null); setUltimateSceneClass(null); setUltimateGlow(false); setBossCameraSide(null);
    setAttackPhase({ side: null, id: null, phase: null }); setApproachMotion({ side: null, id: null });
    setCcKeys({}); setGroundFxMap({}); setImpactFxMap({}); setSlashMap({}); setUnitStatuses({});
    setSheetFxMap({});
    setIsPaused(false);
    setAnimIndex(log.length);
  }

  function damagesFor(side, name) {
    const key = `${side}-${name}`;
    return damageNumbers.filter((d) => d.unitKey === key);
  }

  function statusesFor(side, name) {
    const key = `${side}-${name}`;
    return (unitStatuses[key] || []).map((s) => ({ type: s.type, appliedAt: s.appliedAt, isNew: s.isNew }));
  }

  function groundFxFor(side, name) {
    const key = `${side}-${name}`;
    return groundFxMap[key]?.type || null;
  }

  function groundCrackFor(side, name) {
    const key = `${side}-${name}`;
    return !!groundFxMap[key]?.crack;
  }

  function impactFxFor(side, name) {
    const key = `${side}-${name}`;
    return impactFxMap[key]?.type || null;
  }

  function impactSlamFor(side, name) {
    const key = `${side}-${name}`;
    return !!impactFxMap[key]?.slam;
  }

  function impactTierFor(side, name) {
    const key = `${side}-${name}`;
    return impactFxMap[key]?.tier || null;
  }

  function impactBossFor(side, name) {
    const key = `${side}-${name}`;
    return !!impactFxMap[key]?.boss;
  }

  function slashFor(side, name) {
    const key = `${side}-${name}`;
    return !!slashMap[key];
  }

  function sheetFxFor(side, name) {
    const key = `${side}-${name}`;
    return sheetFxMap[key] || null;
  }

  function hpPulseFor(side, name) {
    return !!hpPulseKeys[`${side}-${name}`];
  }

  function ccFor(side, name) {
    return ccKeys[`${side}-${name}`] || null; // 'freeze' | 'stun' | null
  }

  function rageFor(side, name) { // P1.2: 0..100 заряд ульты
    return Math.max(0, Math.min(100, rageMap[`${side}-${name}`] || 0));
  }

  function approachFor(side, key) {
    return approachMotion.side === side && approachMotion.id === key;
  }

  function attackPhaseFor(side, key) {
    if (!attackPhase?.phase) return null;
    return attackPhase.side === side && attackPhase.id === key ? attackPhase.phase : null;
  }

  const overlay = (
    <div className={`battle-result battle-result--immersive ${playbackDone ? 'battle-result--done' : ''}`}>
      {opponentName && <p className="battle-result__opponent">{t('battleScene.opponent', { name: opponentName })}</p>}

      {battleResult.powerA !== undefined && playbackDone && (() => {
        // «Твоя сила» в бою = мощь БОЕВОГО ОТРЯДА (3 героя, powerA), а не всего
        // аккаунта с резервом. Иначе выходило «6K против 3K, но проиграл» — резерв
        // не воюет, реально дрался отряд ~3K против босса 3K. Сравнение с врагом
        // теперь честное: отряд vs враг.
        const myA = battleResult.powerA;
        return (
        <div
          className="power-vs-row"
          title={t(isPvp ? 'battleScene.powerTipPvp' : 'battleScene.powerTip')}
        >
          <div className="power-vs-side">
            <span className="power-vs-label">{t('battleScene.yourPower')}</span>
            <span className="power-vs-val power-vs-val-a">⚡ ~{fmt(myA)}</span>
          </div>
          <span className="power-vs-mid">
            {myA > battleResult.powerB ? '🔺' : myA < battleResult.powerB ? '🔻' : '➖'}
          </span>
          <div className="power-vs-side">
            <span className="power-vs-label">{t('battleScene.enemyPower')}</span>
            <span className="power-vs-val power-vs-val-b">⚡ ~{fmt(battleResult.powerB)}</span>
          </div>
          {/* PvP: боевая мощь включает бонус здания арены у обеих сторон, поэтому
              выше паспортной из превью — помечаем, чтобы числа не «прыгали». */}
          {isPvp && (
            <span className="power-vs-arena-note">
              {battleResult.powerBreakdown?.passport
                ? t('battleScene.powerArenaBreakdown', {
                  passport: fmt(battleResult.powerBreakdown.passport),
                  pct: battleResult.powerBreakdown.arenaPct,
                })
                : t('battleScene.powerArenaNote')}
            </span>
          )}
        </div>
        );
      })()}

      <div className="battle-scene battle-scene--immersive battle-scene--3d">
        {/* 1.6: размытая копия фона боя на весь экран — на desktop portrait-вьюпорт
            470×625 оставлял по бокам плоские чёрные полосы (#0a0e0a). */}
        <div className="battle-scene__letterbox" aria-hidden>
          <img src={bgSrc} alt="" decoding="async" draggable={false} />
        </div>
        {/* Управление боем — ВНИЗУ по краям, как в играх жанра: пропуск слева,
            скорость справа, обе под большим пальцем.

            Скорость — ОДНА циклическая кнопка ×1 → ×2 → ×3 → ×1, а не три
            подряд. Три кнопки занимали верх экрана и требовали целиться в
            нужную; здесь достаточно жать в одно место, а текущее значение
            написано прямо на кнопке. */}
        <div className="battle-scene__controls">
          {!playbackDone && (
            <button
              type="button"
              className="battle-scene__skip-btn"
              onClick={skipToEnd}
              aria-label={t('battleScene.skipAnim')}
              title={t('battleScene.skipAnim')}
            >
              {/* Значок перемотки вместо слова: «Пропустить» не помещалось в
                  круглую кнопку. Рисуем SVG, а не эмодзи — системная картинка
                  на разных телефонах своя и выпадает из стиля игры. Полный
                  текст остаётся в aria-label и подсказке. */}
              <svg className="battle-scene__ctl-icon" viewBox="0 0 24 24" aria-hidden focusable="false">
                <path d="M4 5.5v13l9-6.5-9-6.5Z" />
                <path d="M13 5.5v13l7-6.5-7-6.5Z" />
                <rect x="20.6" y="5" width="2.4" height="14" rx="1.2" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className="battle-scene__speed-btn"
            onClick={() => setSpeed((prev) => (prev >= 3 ? 1 : prev + 1))}
            aria-label={t('battleScene.speed', { n: speed })}
            title={t('battleScene.speed', { n: speed })}
            data-speed={speed}
          >
            <span className="battle-scene__speed-x" aria-hidden>×</span>
            <span className="battle-scene__speed-n">{speed}</span>
          </button>
        </div>

        {skillFlash && (
          <div className={`battle-skill-flash battle-skill-flash--${skillFlash.side === 'A' ? 'ally' : 'enemy'}`}>
            ⚡ {skillFlash.name}
            {skillFlash.dmg ? <span className="battle-skill-flash__dmg"> −{skillFlash.dmg}</span> : null}
            {skillFlash.heal ? <span className="battle-skill-flash__heal"> +{skillFlash.heal}</span> : null}
          </div>
        )}

        <div
          ref={arenaRef}
          className="battle-scene__viewport battle-scene__viewport--cinematic"
          style={arenaLayoutStyle(bgPack.slug)}
        >
          <div className={`battle-scene__backdrop battle-scene__backdrop--theme-${bgTheme}`} aria-hidden>
            <div className="battle-scene__bg-parallax">
              <picture className="battle-arena__bg-wrap">
                <source type="image/webp" srcSet={bgPack.webp} />
                <img
                  className="battle-arena__bg"
                  src={bgSrc}
                  alt=""
                  decoding="async"
                  fetchpriority="high"
                  style={{
                    objectPosition: arenaLayoutStyle(bgPack.slug)['--arena-bg-pos'] || `center ${BATTLE_BG_GROUND_LINE[bgPack.slug] || '42%'}`,
                  }}
                  onError={onBgError}
                />
              </picture>
            </div>
            <div className={`battle-scene__bg-fog battle-scene__bg-fog--${bgTheme === 'blood-arena' ? 'blood' : bgTheme}`} />
            <div className="battle-arena__vignette" />
            <div className={`battle-arena__foreground battle-arena__foreground--${bgTheme}`} aria-hidden />
            <div className={`battle-arena__ground battle-arena__ground--3d battle-arena__ground--${bgTheme === 'blood-arena' ? 'blood' : bgTheme}`} />
          </div>

          <div
            ref={arenaMeasureRef}
            className={`battle-arena battle-arena--theme-${bgTheme} battle-arena--immersive battle-arena--3d battle-arena--cinematic`}
            data-bg-slug={bgPack.slug}
            style={{
              '--melee-motion-duration': `${640 / (speed === 1 ? BATTLE_SPEED_BASE : speed)}ms`,
              '--velvet-attack-duration': `${640 / (speed === 1 ? BATTLE_SPEED_BASE : speed)}ms`,
            }}
          >
          <div className="battle-arena__stage">
            <div className={`battle-arena__board${shake ? ' battle-arena__board--shake' : ''}${ultimateGlow ? ' battle-arena__board--ultimate' : ''}${cameraZoom ? ' battle-arena__board--zoom' : ''}${hitStop ? ' battle-arena__board--hitstop' : ''}${ultimateSceneClass ? ` ${ultimateSceneClass}` : ''}${bossCameraSide ? ` battle-arena__board--boss-lock-${bossCameraSide.toLowerCase()}` : ''}${burst2dFx ? ' battle-arena__board--focus-impact' : ''}`}>

            {/* Супер-баннер battle-arena: имя ульты крупно по центру на момент
                каста (SKILL_NAME из их движка). Пересоздаётся на каждый ульт. */}
            {active?.kind === 'ultimate' && active?.skillName && (
              <div className="battle-super-banner" key={`super-${active.id}-${active.skillName}`} aria-live="polite">
                {active.skillName}
              </div>
            )}
            {/* ── Шапка боя: HP обеих команд и номер раунда между ними ──
                Раньше здесь ничего не было, а счётчик раундов прятался внизу
                полупрозрачной плашкой. В бою нужно одним взглядом понимать, кто
                кого дожимает; по шести отдельным полоскам над головами это не
                читается. Суммарные полосы дают ответ сразу, а номер раунда
                встаёт туда, где его ищут — по центру между командами. */}
            <div className="battle-topbar">
              <div className="battle-topbar__side">
                <div className="battle-topbar__hp">
                  <i className="battle-topbar__fill battle-topbar__fill--ally" style={{ width: `${teamHpPct.a}%` }} />
                </div>
              </div>
              <div className="battle-round-badge battle-round-badge--top">
                <span>{t('battleScene.round', { n: currentRound })}</span>
              </div>
              <div className="battle-topbar__side battle-topbar__side--right">
                <div className="battle-topbar__hp">
                  <i className="battle-topbar__fill battle-topbar__fill--enemy" style={{ width: `${teamHpPct.b}%` }} />
                </div>
              </div>
            </div>

            <div className="battle-field">
              {projectile && (
                Array.from({ length: projectile.multi || 1 }, (_, i) => (
                  <ProjectileLive
                    key={`proj-${i}`}
                    type={projectile.type}
                    weapon={projectile.weapon}
                    fromSide={projectile.fromSide}
                    index={i}
                    total={projectile.multi || 1}
                    variant={projectile.variant}
                    pattern={projectile.pattern}
                    hueShift={projectile.hueShift}
                    intensity={projectile.intensity}
                    scale={projectile.scale}
                  />
                ))
              )}
              {lineFx && (
                <div className={`battle-field__line-slot battle-field__line-slot--${lineFx.side === 'A' ? 'left' : 'right'}`}>
                  <GroundLineLive type={lineFx.type} />
                </div>
              )}
              {telegraphFx && (
                <div className={`battle-field__telegraph battle-field__telegraph--${telegraphFx.side === 'A' ? 'left' : 'right'}`} />
              )}
              {burst2dFx && (
                <ImpactBurst2DLive side={burst2dFx.side} tone={burst2dFx.tone} point={burst2dFx.point} />
              )}
              {rainFx && (
                <div className={`battle-field__rain-slot battle-field__rain-slot--${rainFx.side === 'A' ? 'left' : 'right'}`}>
                  <RainStrikeLive type={rainFx.type} count={rainFx.count} />
                </div>
              )}
              {comboFx && (
                <div className={`battle-field__combo battle-field__combo--${comboFx.targetKey.startsWith('A-') ? 'left' : 'right'}`}>
                  COMBO x{comboFx.count}
                </div>
              )}
              <div className="battle-side battle-side--allies">
                <div className="battle-formation battle-formation--side">
                  {renderTeamSlots(battleResult.teamAResult, 'A', hpA, heroesCatalog, heroAssets, {
                    active, hit, healing, damagesFor, groundFxFor, groundCrackFor, impactFxFor, impactSlamFor, impactTierFor, impactBossFor, slashFor, sheetFxFor, statusesFor, hpPulseFor, ccFor, rageFor, attackPhaseFor, approachFor,
                    teamA: battleResult.teamAResult, teamB: battleResult.teamBResult,
                    styleFor: sceneUnitStyle,
                    // Отображаемое имя юнита: nameKey (монстры/боссы) → перевод.
                    displayNameFor: (h) => (h?.nameKey ? t(h.nameKey) : h?.name),
                  })}
                </div>
              </div>

              <div className="battle-field__center" aria-hidden />

              <div className="battle-side battle-side--enemies">
                <div className="battle-formation battle-formation--side">
                  {renderTeamSlots(battleResult.teamBResult, 'B', hpB, heroesCatalog, heroAssets, {
                    active, hit, healing, damagesFor, groundFxFor, groundCrackFor, impactFxFor, impactSlamFor, impactTierFor, impactBossFor, slashFor, sheetFxFor, statusesFor, hpPulseFor, ccFor, rageFor, attackPhaseFor, approachFor,
                    teamA: battleResult.teamAResult, teamB: battleResult.teamBResult,
                    styleFor: sceneUnitStyle,
                    displayNameFor: (h) => (h?.nameKey ? t(h.nameKey) : h?.name),
                  }, battleMeta?.enemies)}
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
        </div>
      </div>

      {playbackDone && (
        <>
          <div className={`battle-banner-wrap battle-banner-wrap--${battleResult.winner === 'A' ? 'win' : battleResult.winner === 'draw' ? 'draw' : 'lose'}`}>
            {/* Лента исхода. До 2.0.3 здесь была одна строка мелким шрифтом, и
                победа с поражением отличались только её цветом — итог боя не
                читался с расстояния вытянутой руки. */}
            <div className="battle-ribbon">
              <h3 className={`battle-banner ${battleResult.winner === 'A' ? 'win-text' : 'lose-text'}`}>
                {/* Мирового босса нельзя победить — его можно только бить. Слово
                    «Поражение» тут врёт: заход прошёл штатно, урон засчитан. */}
                {outcomeContext?.mode === 'worldBoss' && battleResult.winner !== 'A'
                  ? t('battleScene.bossAttackDone')
                  : battleResult.winner === 'A' ? t('battleScene.win')
                    : battleResult.winner === 'draw' ? t('battleScene.draw') : t('battleScene.lose')}
              </h3>
              {outcomeContext && (
                <p className="battle-ribbon__mode">
                  {outcomeModeLabel(outcomeContext.mode, outcomeContext.floor, outcomeContext.isBoss, outcomeContext, t)}
                </p>
              )}
            </div>
            {outcomeContext ? (
              <BattleOutcomePanel
                battleResult={battleResult}
                context={outcomeContext}
                fmt={fmt}
              />
            ) : extraResultInfo}
          </div>
          <div className="battle-result-actions">
            <button type="button" className="btn btn-ghost battle-result-actions__back" onClick={onBackToArena || onDone}>
              {backLabel ? '🗺️' : '🏟'} {backLabel || t('battleScene.backArena')}
            </button>
            {/* 1.9.40: «ещё раз» — игрок с 12 боями энергии проходил один и тот
                же путь по меню двенадцать раз. Кнопка повтора убирает всю
                навигацию между боями. */}
            {battleResult.winner === 'A' && onRepeat && (
              <button type="button" className="btn btn-ghost battle-result-actions__repeat" onClick={onRepeat}>
                ↻ {t('battleScene.repeat')}
              </button>
            )}
            {battleResult.winner === 'A' && onNext && (
              <button type="button" className="btn btn-gold battle-result-actions__next" onClick={onNext}>
                {nextLabel || (outcomeContext?.floor ? t('battleScene.nextFloor', { n: outcomeContext.floor + 1 }) : t('battleScene.next'))}
              </button>
            )}
            {battleResult.winner !== 'A' && onUpgradeTeam && (
              <button type="button" className="btn battle-result-actions__upgrade" onClick={onUpgradeTeam}>
                ⚔ {t('battleScene.upgradeTeam')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(overlay, document.body);
  }
  return overlay;
}
