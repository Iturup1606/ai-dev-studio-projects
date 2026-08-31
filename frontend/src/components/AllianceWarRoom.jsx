import React, { lazy, Suspense, useState, useEffect, useCallback } from 'react';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { HEROES_CATALOG, HERO_LOCAL } from '../data/heroesCatalog';

const WarBattleScene = lazy(() => import('./BattleScene'));

// Спека 1.8.0: объявлять войну можно альянсу от 5 участников.
// Backend это тоже валидирует (canDeclare в state), здесь — только UI-гейт.
const WAR_MIN_MEMBERS = 5;
// Пуллинг состояния войны — счётчики/урон меняют и другие игроки.
const WAR_STATE_POLL_MS = 15000;

// h:mm:ss для таймеров войны (конец войны / подготовка).
function warClock(sec) {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// mm:ss для коротких окон (сброс боёв часа, окно группового бонуса).
function shortClock(sec) {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Строка цены: слава — медалью, ресурсы казны — иконками, алмазы — 💎.
function WarCostLine({ cost }) {
  const entries = Object.entries(cost || {}).filter(([, v]) => v > 0);
  if (!entries.length) return null;
  return (
    <span className="war-cost-line">
      {entries.map(([k, v]) => (
        <span key={k} className="war-cost-line__item">
          {k === 'glory' ? '🏅' : k === 'crystals' ? '💎' : <ResourceIcon type={k} size="xs" />} {fmt(v)}
        </span>
      ))}
    </span>
  );
}

// Полноэкранный бой войны — тот же BattleScene, что у гильд-босса/осады.
function WarBattleOverlay({ battle, onClose }) {
  const { t } = useI18n();
  if (!battle?.result) return null;
  const resultInfo = (
    <div className={`siege-battle-outcome ${battle.targetBeaten ? 'is-win' : ''}`}>
      <span className="siege-battle-outcome__kicker">{battle.targetNick}</span>
      <strong>{t('alliance.warRoom.damageDealt', { n: fmt(battle.damageDealt) })}</strong>
      {battle.groupBonusMult > 1 && (
        <span className="guild-attack-reward">{t('alliance.warRoom.groupBonusApplied', { mult: battle.groupBonusMult })}</span>
      )}
      {battle.targetBeaten && (
        <span className="guild-attack-defeat-msg">{t('alliance.warRoom.targetBeatenMsg')}</span>
      )}
    </div>
  );
  return (
    <Suspense fallback={<div className="battle-scene battle-scene--loading"><p>{t('alliance.warRoom.loadingBattle')}</p></div>}>
      <WarBattleScene
        battleResult={battle.result}
        battleMeta={battle.battleMeta}
        opponentName={battle.targetNick}
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
        onDone={onClose}
        onBackToArena={onClose}
        backLabel={t('alliance.warRoom.backToWar')}
        extraResultInfo={resultInfo}
      />
    </Suspense>
  );
}

// Сворачиваемая секция вклада (1.8.1): «Игроки клана» / «Союзники».
// Свёрнута по умолчанию, строки отсортированы по урону (сортировка — у родителя).
function WarContributorsSection({ testid, title, rows }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="war-contrib" data-testid={`war-contributors-${testid}`}>
      <button
        type="button"
        className="war-contrib__head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid={`war-contributors-toggle-${testid}`}
      >
        <span>{title} · {rows.length}</span>
        <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="war-contrib__list">
          {rows.length === 0 && <p className="cds-hint">{t('alliance.warRoom.contributorsEmpty')}</p>}
          {rows.map((row, i) => (
            <div key={row.userId || i} className="war-contrib__row" data-testid={`war-contributor-${testid}-${row.userId}`}>
              <span className="war-contrib__nick">
                {i + 1}. {row.nick}
                {row.isAlly && <em className="war-contrib__ally">({t('alliance.warRoom.allyBadge')})</em>}
              </span>
              <span className="war-contrib__damage">⚔ {fmt(row.damage || 0)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Вкладка «Война» (1.8.0): состояние приезжает с GET /api/alliance/war/state.
// Фазы: none (список кланов для объявления), preparing (обратный отсчёт),
// active (полоса урона, цели, групповой бонус, союзники). Атака возвращает
// полный бой ({ result, battleMeta, ... }) — показываем BattleScene.
export default function AllianceWarRoom({ userId, guild, canManage, guildList = [], warBoard = [], onUpdate, onUserUpdate }) {
  const { t } = useI18n();
  const [state, setState] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [battle, setBattle] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Подтверждение объявления войны: война тратит казну и втягивает весь
  // альянс — один случайный тап по btn-red не должен её начинать.
  const [declareTarget, setDeclareTarget] = useState(null);

  const loadState = useCallback(async () => {
    try {
      const data = await api(`/api/alliance/war/state/${userId}`);
      setState(data);
    } catch { /* ignore — сохраняем прошлое состояние до следующего полла */ }
  }, [userId]);

  useEffect(() => {
    loadState();
    const poll = window.setInterval(loadState, WAR_STATE_POLL_MS);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(poll); window.clearInterval(clock); };
  }, [loadState]);

  async function declareWar(targetAllianceId) {
    setDeclareTarget(null);
    setBusy(true);
    setError('');
    try {
      // Канонический контракт — targetAllianceId; payload продублирован
      // в backend-тесте tests/alliance-war-declare-payload.test.js — при смене обновить его.
      await api('/api/alliance/war/declare', { userId, targetAllianceId });
      // Состояние войны перечитываем — declare по контракту не возвращает alliance.
      await loadState();
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function attack(target) {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/war/attack', { userId, targetUserId: target.userId });
      if (data.result) {
        // Бой показываем оверлеем; состояние войны обновим после закрытия.
        // Приводим поля ответа к тем, что читает оверлей: бэкенд отдаёт
        // damage / target.beaten / groupBonus.mult, а оверлей ждал
        // damageDealt / targetBeaten / groupBonusMult — из-за расхождения
        // урон и групповой бонус после боя не показывались вовсе.
        setBattle({
          ...data,
          targetNick: target.nick,
          damageDealt: Number(data.damage) || 0,
          targetBeaten: Boolean(data.target?.beaten ?? data.won),
          groupBonusMult: 1 + (Number(data.groupBonus?.mult) || 0),
        });
      } else {
        await loadState();
      }
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  // Помощь союзником: side — allianceId стороны (проверено в backend-контракте).
  async function assist(warId, side) {
    if (!warId || !side) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/alliance/war/assist', { userId, warId, side });
      await loadState();
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  function closeBattle() {
    setBattle(null);
    loadState();
  }

  const phase = state?.phase || 'none';
  const war = state?.war || null;
  // canDeclare приезжает в state (спека держит его внутри war — читаем оба места).
  const canDeclare = Boolean(state?.canDeclare ?? war?.canDeclare);
  const declareCost = state?.declareCost || war?.declareCost || null;

  const opponent = war?.opponent || null;
  const damage = war?.damage || { ours: 0, theirs: 0 };
  const damageTotal = (damage.ours || 0) + (damage.theirs || 0);
  const damagePct = damageTotal > 0 ? Math.round(((damage.ours || 0) / damageTotal) * 100) : 50;
  const progress = war?.myProgress || null;
  const groupBonus = war?.groupBonus || null;
  const groupBonusActive = groupBonus && (groupBonus.expiresAt || 0) > now && (groupBonus.mult || 1) > 1;
  const targets = [...(war?.targets || [])].sort((a, b) => (b.power || 0) - (a.power || 0));
  // Вклад сторон (1.8.1): contributors.ours — все, кто бил ЗА нас: игроки
  // клана (isAlly=false) и союзники (isAlly=true). theirs — вражеская сторона,
  // в двух секциях не показывается. Сортировка по урону (бэкенд уже сортирует,
  // но не полагаемся на это).
  const contributors = war?.contributors || null;
  const contributorsOurs = [...(contributors?.ours || [])].sort((a, b) => (b.damage || 0) - (a.damage || 0));
  const contributorsClan = contributorsOurs.filter((c) => !c.isAlly);
  const contributorsAllies = contributorsOurs.filter((c) => c.isAlly);
  const allies = war?.allies || [];
  const battlesLeft = progress?.battlesLeft ?? 0;
  // Войны чужих кланов, к которым можно присоединиться союзником (фаза none).
  const assistable = Array.isArray(state?.assistable) ? state.assistable : [];

  const enemies = guildList.filter((g) => g.id !== guild.id);
  const history = Array.isArray(guild.warHistory) ? guild.warHistory : [];

  const allianceName = useCallback((id) => {
    if (!id) return t('alliance.warMap.unknownAlliance');
    if (id === guild.id) return `[${guild.tag}] ${guild.name}`;
    const g = guildList.find((entry) => entry.id === id);
    return g ? `[${g.tag}] ${g.name}` : id;
  }, [guild.id, guild.name, guild.tag, guildList, t]);

  return (
    <div className="alliance-war-room">
      {battle?.result && <WarBattleOverlay battle={battle} onClose={closeBattle} />}

      {/* Ошибка — до карточек, у начала экрана: при активной войне с длинным
          списком целей ошибка атаки внизу уходила за сгиб, и тап по
          «Атаковать» выглядел как «ничего не произошло». */}
      {error && <p className="sheet-error">{error}</p>}

      {/* Подтверждение объявления войны — с повтором цены и цели. */}
      {declareTarget && (
        <div className="sheet-overlay" onClick={() => setDeclareTarget(null)}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="confirm-sheet__title">{t('alliance.warRoom.declareConfirmTitle')}</h3>
            <p className="confirm-sheet__msg">
              {t('alliance.warRoom.declareConfirmMsg', { tag: declareTarget.tag, name: declareTarget.name })}
            </p>
            {declareCost && (
              <p className="confirm-sheet__msg">{t('alliance.warRoom.declareCost')}: <WarCostLine cost={declareCost} /></p>
            )}
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={() => setDeclareTarget(null)}>{t('common.cancel')}</button>
              <button
                type="button"
                className="btn confirm-sheet__ok"
                disabled={busy}
                data-testid="war-declare-confirm"
                onClick={() => declareWar(declareTarget.id)}
              >
                {t('alliance.warRoom.declareBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === 'preparing' && war && (
        <div className="alliance-war-card" data-testid="war-phase-preparing">
          <div className="alliance-war-card__head">
            <span className="war-map-kicker">{t('alliance.warRoom.preparingTitle')}</span>
            <strong className="alliance-war-card__timer">
              ⏳ {t('alliance.warRoom.startsIn', { time: warClock(Math.ceil(((war.prepEndsAt || 0) - now) / 1000)) })}
            </strong>
          </div>
          {opponent && (
            <div className="war-opponent">
              <AllianceEmblem emblem={opponent.emblem} size={40} />
              <strong>[{opponent.tag}] {opponent.name}</strong>
            </div>
          )}
          <p className="cds-hint">{t('alliance.warRoom.preparingHint')}</p>
        </div>
      )}

      {phase === 'active' && war && (
        <div className="alliance-war-card" data-testid="war-phase-active">
          <div className="alliance-war-card__head">
            <span className="war-map-kicker">{t('alliance.warRoom.currentWar')}</span>
            <strong className="alliance-war-card__timer">
              ⏳ {t('alliance.warRoom.endsIn', { time: warClock(Math.ceil(((war.endsAt || 0) - now) / 1000)) })}
            </strong>
          </div>

          {opponent && (
            <div className="war-opponent">
              <AllianceEmblem emblem={opponent.emblem} size={40} />
              <strong>[{opponent.tag}] {opponent.name}</strong>
            </div>
          )}

          <div className="war-damage" data-testid="war-damage-bar">
            <div className="war-damage__labels">
              <span className="war-damage__ours-label">{t('alliance.warRoom.damageOurs')} · <b>{fmt(damage.ours || 0)}</b></span>
              <span className="war-damage__theirs-label"><b>{fmt(damage.theirs || 0)}</b> · {t('alliance.warRoom.damageTheirs')}</span>
            </div>
            <div className="war-damage__track">
              <i style={{ width: `${damagePct}%` }} />
            </div>
          </div>

          {progress && (
            <div className="war-progress" data-testid="war-progress">
              <span>{t('alliance.warRoom.battlesLeft', { n: battlesLeft })}
                {progress.hourResetsAt > now && (
                  <small> · {t('alliance.warRoom.battlesReset', { time: shortClock(Math.ceil((progress.hourResetsAt - now) / 1000)) })}</small>
                )}
              </span>
              <span>{t('alliance.warRoom.targetsProgress', { beaten: progress.beatenCount || 0, total: progress.totalTargets || targets.length, cycle: progress.cycle || 1 })}</span>
            </div>
          )}

          <div className={`war-group-bonus ${groupBonusActive ? 'is-active' : ''}`} data-testid="war-group-bonus">
            {groupBonusActive ? (
              <span>{t('alliance.warRoom.groupBonusActive', {
                mult: groupBonus.mult,
                n: groupBonus.attackers || 0,
                time: shortClock(Math.ceil((groupBonus.expiresAt - now) / 1000)),
              })}</span>
            ) : (
              <span>{t('alliance.warRoom.groupBonusInactive')}</span>
            )}
          </div>

          <h4 className="section-title">{t('alliance.warRoom.targetsTitle')}</h4>
          <div className="war-targets" data-testid="war-targets">
            {targets.length === 0 && <p className="cds-hint">{t('alliance.warRoom.targetsEmpty')}</p>}
            {targets.map((target) => (
              <div key={target.userId} className={`war-target ${target.beaten ? 'is-beaten' : ''}`} data-testid={`war-target-${target.userId}`}>
                <div className="war-target__info">
                  <span className="war-target__nick">{target.nick}</span>
                  <span className="war-target__power">⚡{fmt(target.power || 0)}</span>
                </div>
                {target.beaten ? (
                  <span className="war-target__beaten">{t('alliance.warRoom.targetBeaten')}</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-red btn-tiny"
                    disabled={busy || battlesLeft <= 0}
                    onClick={() => attack(target)}
                  >
                    {busy ? t('alliance.warRoom.attacking') : t('alliance.warRoom.attackBtn')}
                  </button>
                )}
              </div>
            ))}
          </div>

          {contributors && (
            <div className="war-contributors" data-testid="war-contributors">
              <WarContributorsSection testid="clan" title={t('alliance.warRoom.contributorsClan')} rows={contributorsClan} />
              <WarContributorsSection testid="allies" title={t('alliance.warRoom.contributorsAllies')} rows={contributorsAllies} />
            </div>
          )}

          {allies.length > 0 && (
            <div className="war-allies" data-testid="war-allies">
              <h4 className="section-title">{t('alliance.warRoom.alliesTitle')}</h4>
              {allies.map((ally) => (
                <div key={ally.warId || ally.userId} className="war-ally-row">
                  <span>{ally.nick}</span>
                  <span className="cds-hint">{t('alliance.warRoom.allySide', { side: ally.side })}</span>
                  {ally.warId && (
                    <button type="button" className="btn-tiny" disabled={busy} onClick={() => assist(ally.warId, ally.side)}>
                      {t('alliance.warRoom.assistBtn')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {phase === 'none' && (
        <div className="alliance-war-card alliance-war-card--idle" data-testid="war-phase-none">
          <h4 className="section-title">{t('alliance.warRoom.noWar')}</h4>
          <p className="cds-hint">{t('alliance.warRoom.noWarHint')}</p>
          {canManage && canDeclare && (
            <div className="war-declare" data-testid="war-declare">
              <h4 className="section-title">{t('alliance.warRoom.declareListTitle')}</h4>
              {declareCost && (
                <p className="cds-hint">{t('alliance.warRoom.declareCost')}: <WarCostLine cost={declareCost} /></p>
              )}
              {enemies.map((g) => {
                const tooSmall = (g.memberCount || 0) < WAR_MIN_MEMBERS;
                return (
                  <div key={g.id} className="war-declare-row">
                    <span className="war-declare-row__name">
                      [{g.tag}] {g.name} · {t('alliance.lvlShort', { n: g.level || 1 })} · {t('alliance.warRoom.membersShort', { n: g.memberCount || 0 })}
                    </span>
                    {tooSmall ? (
                      <span className="cds-hint">{t('alliance.warRoom.declareMinMembers', { n: WAR_MIN_MEMBERS })}</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-red btn-tiny"
                        data-testid={`war-declare-${g.id}`}
                        disabled={busy}
                        onClick={() => setDeclareTarget(g)}
                      >
                        {t('alliance.warRoom.declareBtn')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {canManage && !canDeclare && state && (
            <p className="cds-hint">{t('alliance.warRoom.declareUnavailable')}</p>
          )}
        </div>
      )}

      {/* Чужие активные войны, к которым можно присоединиться союзником
          (приезжает в state.assistable — сейчас backend отдаёт его в фазе none). */}
      {assistable.length > 0 && (
        <div className="war-assistable" data-testid="war-assistable">
          <h4 className="section-title">{t('alliance.warRoom.assistableTitle')}</h4>
          {assistable.map((w) => (
            <div key={w.warId} className="war-assistable-row" data-testid={`war-assistable-${w.warId}`}>
              <div className="war-assistable-row__info">
                <span className="war-assistable-row__vs">
                  [{w.attacker?.tag || '?'}] {t('alliance.warRoom.assistVs')} [{w.defender?.tag || '?'}]
                </span>
                <span className="cds-hint">
                  ⏳ {t('alliance.warRoom.endsIn', { time: warClock(Math.ceil(((w.endsAt || 0) - now) / 1000)) })}
                </span>
              </div>
              <div className="war-assistable-row__actions">
                <button
                  type="button"
                  className="btn-tiny"
                  disabled={busy || w.attacker?.full}
                  title={w.attacker?.full ? t('alliance.warRoom.assistFull') : undefined}
                  onClick={() => assist(w.warId, w.attacker?.allianceId)}
                >
                  {t('alliance.warRoom.assistAttackers')}
                </button>
                <button
                  type="button"
                  className="btn-tiny"
                  disabled={busy || w.defender?.full}
                  title={w.defender?.full ? t('alliance.warRoom.assistFull') : undefined}
                  onClick={() => assist(w.warId, w.defender?.allianceId)}
                >
                  {t('alliance.warRoom.assistDefenders')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <div className="alliance-war-history">
          <h4 className="section-title">{t('alliance.warRoom.history')}</h4>
          {history.map((h) => (
            <div key={h.id || h.resolvedAt} className="alliance-war-history-row">
              <span>
                {allianceName(h.attackerId)} {fmt(h.points?.[h.attackerId] || 0)}
                {' : '}
                {fmt(h.points?.[h.defenderId] || 0)} {allianceName(h.defenderId)}
              </span>
              <strong className={h.winnerId === guild.id ? 'is-win' : 'is-loss'}>
                {h.winnerId === guild.id ? t('alliance.warRoom.youWon') : t('alliance.warRoom.youLost')}
              </strong>
            </div>
          ))}
        </div>
      )}

      {warBoard.length > 0 && (
        <div className="alliance-war-board">
          <h4 className="section-title">{t('alliance.warRoom.board')}</h4>
          {warBoard.map((entry) => (
            <div key={entry.warId} className="alliance-war-history-row">
              <span>[{entry.tag}] {entry.name}</span>
              <strong>{fmt(entry.points)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
