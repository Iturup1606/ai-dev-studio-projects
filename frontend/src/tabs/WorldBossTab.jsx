import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { assetUrl } from '../utils/imageAssets';
import { RES_ICON_PATHS } from '../app/gameUiShared';
import { HEROES_CATALOG, HERO_LOCAL } from '../data/heroesCatalog';
import { liveWindow, windowCrossed } from '../utils/windowClock';
import './WorldBossTab.css';

// Полноэкранный бой — единый рендер, что и у геройских боёв: движок arena
// (точь-в-точь, боссы анимированы) когда canRenderInArena, иначе фолбэк на
// статичный BattleScene. Все 3 текущих босса имеют спрайты в движке.
import { BattleAnimationView } from './BattleTab';

const UNLOCK_LORD_LEVEL = 3;
const ICON = (name) => assetUrl(`/images/ui/world-boss/${name}.webp`);
const STAGE_BG = assetUrl('/images/backgrounds/world-boss-bg.webp');
const SHARD_ICON = assetUrl('/images/materials/world_boss_shard.webp');
const CHAMPION_FRAME_ICON = assetUrl('/images/ui/cosmetics/world-boss-champion-frame.webp');

// «Досье» — четвёртая вкладка (2.0.4, просьба игроков): к кому босс уязвим и
// кто выйдет завтра. Отряд под босса собирают ЗАРАНЕЕ, а не в час атаки.
/**
 * Нижний ряд — РОВНО ТРИ ячейки: столько их нарисовано на фоне сцены
 * (`.wb-tabs` — сетка repeat(3, 1fr) высотой в одну строку). Четвёртой
 * вкладкой («Досье», 2.0.7) ряд переполнялся: лишняя кнопка переносилась на
 * вторую строку и «Рейтинг» уезжал вниз, за пределы плиты.
 *
 * Досье живёт отдельной кнопкой-вопросом в шапке (см. `.wb-dossier-btn`): это
 * справка о боссе, а не такой же раздел, как призы и рейтинг.
 */
const SECTIONS = ['boss', 'rewards', 'ranking'];
const SECTION_ICON = { boss: 'tab-boss', rewards: 'tab-rewards', ranking: 'tab-ranking' };
const MILESTONE_ICON = { 10: 'milestone-common', 25: 'milestone-rare', 50: 'milestone-epic', 75: 'milestone-epic', 100: 'milestone-legendary' };

/** ч:мм:сс — окно длится час, до следующего бывает больше. */
function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function BattleOverlay({ battle, bossName, onClose, t }) {
  if (!battle?.result) return null;
  const bd = battle.bossDamage || {};
  const personal = battle.personal || {};
  const info = (
    <div className="wb-outcome" data-testid="world-boss-outcome">
      <span className="wb-outcome__kicker">{bossName}</span>
      <strong>{t('worldBoss.damageDealt', { n: fmt(battle.damage || 0) })}</strong>
    </div>
  );
  return (
    <Suspense fallback={null}>
      <BattleAnimationView
        battleResult={battle.result}
        battleMeta={battle.battleMeta}
        onDone={onClose}
        onBackToArena={onClose}
        backLabel={t('worldBoss.back')}
        extraResultInfo={info}
        /* Полный разбор боя вместо одной цифры: сводка, вклад каждого героя,
           MVP и журнал — то же, что после арены и подземелья. */
        outcomeContext={{
          mode: 'worldBoss',
          bossName,
          combatReport: battle.combatReport,
          teamSnapshot: battle.teamSnapshot,
          bossDamage: {
            dealt: battle.damage || 0,
            best: bd.best || 0,
            isBest: !!bd.isBest,
            dayDamage: personal.damage || 0,
            normPct: personal.pct || 0,
            rank: personal.rank || 0,
          },
        }}
        /* Каталог героев и арты обязательны: без них BattleScene падал на
           heroesCatalog.find, и вкладка после атаки показывала «Раздел временно
           недоступен» — при этом урон на сервере уже был засчитан. */
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
      />
    </Suspense>
  );
}

/**
 * Досье босса (2.0.4, просьба игроков): «хотелось бы видеть инфо о боссе до
 * того, как он появится, — уязвим ли он к магам или лучникам».
 *
 * Проценты берём из ответа сервера, а не пишем в вёрстке: они завязаны на
 * боевые константы (слабость ×1.35, кольцо контр ×1.18) и должны меняться
 * вместе с ними. Список «кто дальше» — из жёсткой ротации по дню года, так
 * что отряд можно собрать заранее.
 */
export function BossDossier({ boss, upcoming, t }) {
  const d = boss?.dossier;
  if (!d) return <div className="wb-panel wb-panel--dossier"><p className="wb-panel__hint">{t('common.loading')}</p></div>;

  const roleName = (r) => (r ? t(`worldBoss.role.${r}`) : '—');
  return (
    <div className="wb-panel wb-panel--dossier">
      <div className="wb-dossier__head">
        <span className="wb-dossier__tag wb-dossier__tag--weak">
          {t('worldBoss.dossier.weakTo', { role: roleName(d.weakTo), pct: d.weakToBonusPct })}
        </span>
        {d.counteredBy && (
          <span className="wb-dossier__tag">
            {t('worldBoss.dossier.counteredBy', { role: roleName(d.counteredBy), pct: d.counterBonusPct })}
          </span>
        )}
        <span className="wb-dossier__tag wb-dossier__tag--danger">
          {t('worldBoss.dossier.strongAgainst', { role: roleName(d.strongAgainst) })}
        </span>
      </div>

      <div className="wb-dossier__grid">
        <span className="wb-dossier__cell"><small>{t('worldBoss.dossier.role')}</small><b>{roleName(d.role)}</b></span>
        <span className="wb-dossier__cell"><small>{t('worldBoss.dossier.element')}</small><b>{t(`worldBoss.element.${d.element}`)}</b></span>
        <span className="wb-dossier__cell"><small>{t('worldBoss.dossier.defense')}</small><b>{d.defensePct}%</b></span>
      </div>

      {d.skills?.length > 0 && (
        <>
          <p className="wb-dossier__title">{t('worldBoss.dossier.skills')}</p>
          <ul className="wb-dossier__skills">
            {d.skills.map((sk) => (
              <li key={sk.name} className="wb-dossier__skill">
                <span className="wb-dossier__skill-head">
                  <b>{sk.nameKey && t(sk.nameKey) !== sk.nameKey ? t(sk.nameKey) : sk.name}</b>
                  {sk.damagePct > 0 && <span className="wb-dossier__skill-dmg">{sk.damagePct}%</span>}
                  <span className="wb-dossier__skill-cd">{t('worldBoss.dossier.cd', { n: sk.cooldown })}</span>
                </span>
                <span className="wb-dossier__skill-desc">{sk.desc}</span>
                {sk.tags?.length > 0 && (
                  <span className="wb-dossier__skill-tags">
                    {sk.tags.map((tag) => (
                      <i key={tag} className="wb-dossier__skill-tag">{t(`worldBoss.tag.${tag}`)}</i>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {/* Как достаётся сердце босса (2.0.22): единственный материал, общий для
          всей экипировки, поэтому его добыча вынесена прямо в досье. */}
      <p className="wb-dossier__title">{t('worldBoss.dossier.dropTitle')}</p>
      <ul className="wb-dossier__drops">
        <li className="wb-dossier__trait">
          <b>{t('worldBoss.dossier.heartFromBattle')}</b>
          <span>{t('worldBoss.dossier.heartFromBattleBody')}</span>
        </li>
        <li className="wb-dossier__trait">
          <b>{t('worldBoss.dossier.heartFromBoss')}</b>
          <span>{t('worldBoss.dossier.heartFromBossBody')}</span>
        </li>
        <li className="wb-dossier__trait">
          <b>{t('worldBoss.dossier.heartNeed')}</b>
          <span>{t('worldBoss.dossier.heartNeedBody')}</span>
        </li>
      </ul>

      <p className="wb-dossier__title">{t('worldBoss.dossier.traits')}</p>
      <ul className="wb-dossier__traits">
        {d.traits.map((key) => (
          <li key={key} className="wb-dossier__trait">
            <b>{t(`worldBoss.trait.${key}.head`)}</b>
            <span>{t(`worldBoss.trait.${key}.body`)}</span>
          </li>
        ))}
      </ul>

      {upcoming?.length > 0 && (
        <>
          <p className="wb-dossier__title">{t('worldBoss.dossier.upcoming')}</p>
          <ul className="wb-dossier__next">
            {upcoming.map((b) => (
              <li key={b.date} className="wb-dossier__next-row">
                <img src={assetUrl(b.art)} alt="" loading="lazy" />
                <span className="wb-dossier__next-body">
                  <b>{t(b.nameKey) !== b.nameKey ? t(b.nameKey) : b.name}</b>
                  <small>{t('worldBoss.dossier.weakShort', { role: roleName(b.weakTo) })}</small>
                </span>
                <span className="wb-dossier__next-date">{b.date.slice(5)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * Экран мирового босса по арт-макету: фон-сцена задаёт все рамки (заголовок,
 * рунный круг, плита урона, шкала, плита статистики, медальоны попыток, кнопка
 * и нижние вкладки), а числа, шкала и текст рисуются поверх HTML/CSS — так
 * требует спека пакета. Координаты — доли фона (903×1741), поэтому экран
 * одинаково собирается на любой ширине.
 */
export default function WorldBossTab({ userId, lordLevel = 1, onUserUpdate, onHome, resources = {}, shards = 0 }) {
  const { t } = useI18n();
  const [state, setState] = useState(null);
  const [section, setSection] = useState('boss');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [battle, setBattle] = useState(null);
  const [, setTick] = useState(0);
  // Момент получения состояния: остатки окна сервер отдаёт НА ЭТУ МЕТКУ, от неё
  // и отсчитываем (см. utils/windowClock).
  const [receivedAt, setReceivedAt] = useState(0);
  // Дельта личного места за сегодня (аудит «рейтинг меняется», 03.09):
  // показываем игроку, что движение места — норма живого рейтинга, а не баг.
  const [rankDelta, setRankDelta] = useState(null);
  // Режим правки положения арта босса (2.0.22): владелец двигает фигуру мышью,
  // смещение хранится локально — это подгонка вида, а не игровое состояние.
  const [editBoss, setEditBoss] = useState(false);
  const [bossOffset, setBossOffset] = useState(() => {
    try { return JSON.parse(localStorage.getItem('wb_boss_offset') || '{"x":0,"y":0}'); }
    catch { return { x: 0, y: 0 }; }
  });
  // Смещение кнопки «+» (докупить попытку) — двигается в режиме правки.
  const [buyOffset, setBuyOffset] = useState(() => {
    try { return JSON.parse(localStorage.getItem('wb_buy_offset') || '{"x":0,"y":0}'); }
    catch { return { x: 0, y: 0 }; }
  });
  const dragRef = React.useRef(null);
  const buyDragRef = React.useRef(null);
  // Отличаем клик от перетаскивания: если «+» реально сдвинули, покупку не зовём.
  const buyMovedRef = React.useRef(false);

  const onBossPointerDown = useCallback((e) => {
    if (!editBoss) return;
    e.preventDefault();
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: bossOffset.x, oy: bossOffset.y };
  }, [editBoss, bossOffset]);

  const onBuyPointerDown = useCallback((e) => {
    if (!editBoss) return;
    e.preventDefault();
    e.stopPropagation();
    buyMovedRef.current = false;
    buyDragRef.current = { sx: e.clientX, sy: e.clientY, ox: buyOffset.x, oy: buyOffset.y };
  }, [editBoss, buyOffset]);

  useEffect(() => {
    if (!editBoss) return undefined;
    const move = (e) => {
      if (dragRef.current) {
        const { sx, sy, ox, oy } = dragRef.current;
        setBossOffset({ x: ox + (e.clientX - sx), y: oy + (e.clientY - sy) });
      }
      if (buyDragRef.current) {
        const { sx, sy, ox, oy } = buyDragRef.current;
        if (Math.abs(e.clientX - sx) > 3 || Math.abs(e.clientY - sy) > 3) buyMovedRef.current = true;
        setBuyOffset({ x: ox + (e.clientX - sx), y: oy + (e.clientY - sy) });
      }
    };
    const up = () => {
      if (dragRef.current) {
        dragRef.current = null;
        setBossOffset((o) => { try { localStorage.setItem('wb_boss_offset', JSON.stringify(o)); } catch { /* ignore */ } return o; });
      }
      if (buyDragRef.current) {
        buyDragRef.current = null;
        setBuyOffset((o) => { try { localStorage.setItem('wb_buy_offset', JSON.stringify(o)); } catch { /* ignore */ } return o; });
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [editBoss]);

  const locked = lordLevel < UNLOCK_LORD_LEVEL;

  /** Любой свежий ответ обновляет и состояние, и метку — иначе часы «замрут». */
  const applyState = useCallback((data) => {
    // Личные поля append-only (урон, лучший удар): полл с чужого инстанса
    // может на пару секунд отстать от своей только что показанной атаки
    // (троттл refresh'а) — не опускаем их ниже уже показанного в сессии,
    // иначе «мой урон бегает» на глазах у игрока (аудит 04.09).
    setState((prev) => {
      if (!prev?.personal || !data?.personal) return data;
      const merged = { ...data };
      merged.personal = {
        ...data.personal,
        damage: Math.max(Number(data.personal.damage) || 0, Number(prev.personal.damage) || 0),
        best: Math.max(Number(data.personal.best) || 0, Number(prev.personal.best) || 0),
      };
      // Но не старше суток: дата сменилась (новые сутки) — личное обнуляем.
      if (prev.boss?.date && data.boss?.date && prev.boss.date !== data.boss.date) {
        merged.personal = data.personal;
      }
      return merged;
    });
    setReceivedAt(Date.now());
  }, []);

  const load = useCallback(async () => {
    if (!userId || locked) return;
    try {
      applyState(await api(`/api/world-boss/state/${userId}`, null, { method: 'GET' }));
    } catch (e) {
      setMsg(normalizeAppError(e, t));
    }
  }, [userId, locked, t, applyState]);

  useEffect(() => { load(); }, [load]);
  // Дельта места: сверяем с последним показанным игроку местом этого дня
  // (localStorage — дёшево и не трогает профиль на GET).
  useEffect(() => {
    const rank = state?.personal?.rank;
    if (!rank || !userId) { setRankDelta(null); return; }
    try {
      const key = `wb:lastRank:${userId}`;
      const today = new Date().toISOString().slice(0, 10);
      const prev = JSON.parse(localStorage.getItem(key) || 'null');
      if (!prev || prev.date !== today) {
        localStorage.setItem(key, JSON.stringify({ date: today, rank }));
        setRankDelta(null);
        return;
      }
      // >0 — место улучшилось (было 12, стало 6), <0 — ухудшилось.
      setRankDelta(prev.rank === rank ? 0 : prev.rank - rank);
      if (prev.rank !== rank) localStorage.setItem(key, JSON.stringify({ date: today, rank }));
    } catch { setRankDelta(null); }
  }, [state?.personal?.rank, userId]);
  // Тик раз в секунду перерисовывает ЖИВОЙ остаток (liveWindow), а не константу
  // из ответа. Состояние переспрашиваем раз в минуту — запас HP общий и меняется
  // от чужих атак — и НЕМЕДЛЕННО, когда отсчёт добежал до нуля: окно открылось
  // или закрылось, и все числа на экране уже другие.
  useEffect(() => {
    const tick = setInterval(() => {
      setTick((n) => n + 1);
      if (windowCrossed(state?.window, receivedAt)) load();
    }, 1000);
    const poll = setInterval(load, 60000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [load, state, receivedAt]);

  async function buyAttempt() {
    if (busy) return;
    // Списываем алмазы — спрашиваем подтверждение (замечание владельца).
    const cost = state?.window?.attackPurchaseCost || 0;
    if (!window.confirm(t('worldBoss.buyConfirm', { cost }))) return;
    setBusy(true);
    setMsg('');
    try {
      const data = await api('/api/world-boss/buy-attempt', { userId });
      if (data.user) onUserUpdate?.(data.user);
      setMsg(t('worldBoss.buyDone', { cost: data.cost }));
      // СРАЗУ обновляем состояние боя (attacksLeft/попытки), иначе кнопка
      // «Атаковать» остаётся заблокированной старым значением до опроса (60с) —
      // «купил попытку, а атаковать нельзя».
      await load();
    } catch (e) {
      setMsg(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  async function attack() {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const data = await api('/api/world-boss/attack', { userId });
      setBattle({
        result: data.result,
        battleMeta: data.battleMeta,
        damage: data.damage,
        // Разбор боя: без него экран показывал одну цифру урона, и учиться на
        // бое было не на чем (просьба игроков 2.0.4).
        combatReport: data.combatReport,
        teamSnapshot: data.teamSnapshot,
        bossDamage: data.bossDamage,
        // Личный прогресс за сутки — тот, что уже посчитан сервером.
        personal: data.worldBoss?.personal,
      });
      applyState(data.worldBoss);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setMsg(normalizeAppError(e, t));
      // Экран обязан сойтись с сервером даже при ошибке/таймауте: атака могла
      // УЖЕ примениться (урон и попытка в KV), а клиент показывает старые
      // попытки — игрок жмёт ещё раз и делает вторую атаку (аудит 04.09
      // «попытка не засчитывается»). load() не ждём: сообщение уже показано.
      load().catch(() => {});
    }
    setBusy(false);
  }

  async function claim(path) {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const data = await api(path, { userId });
      applyState(data.worldBoss);
      if (data.user) onUserUpdate?.(data.user);
      setMsg(t('worldBoss.claimed'));
    } catch (e) {
      setMsg(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  if (locked || !state) {
    return (
      <div className="tab-content">
        <p className="wb-plain">{locked ? t('worldBoss.locked', { level: UNLOCK_LORD_LEVEL }) : t('common.loading')}</p>
      </div>
    );
  }

  const { boss, personal, milestones, ranking } = state;
  const previous = state.previous || null;
  // Окно — ЖИВОЕ: остаток с поправкой на время, прошедшее с ответа сервера.
  const win = liveWindow(state.window, receivedAt);
  // Фолбэк: старый сервер мог не прислать агрегаты — считаем из запаса HP,
  // иначе на экране появлялся NaN.
  const totalDamage = Number.isFinite(state.totalDamage) ? state.totalDamage : Math.max(0, (state.maxHp || 0) - (state.hp || 0));
  const progressPct = Number.isFinite(state.progressPct)
    ? state.progressPct
    : (state.maxHp ? Math.round(((state.maxHp - state.hp) / state.maxHp) * 1000) / 10 : 0);
  const bossName = boss.nameKey ? t(boss.nameKey) : boss.name;
  // Гейт держит СЕРВЕР: окно активно и остались попытки. Нулевой HP босса атаку
  // НЕ запирает — убийство коллективное, событие не закрывается, и купленная
  // попытка обязана сработать (иначе «попытка отображается, а атаковать нельзя»).
  // Зеркало `state.hp > 0` на клиенте как раз и врало против серверного правила.
  const canAttack = win.active && win.attacksLeft > 0 && !busy;
  const claimable = milestones.some((m) => m.reached && !m.claimed);
  // Вне окна сервер отдаёт attacksLeft = 0 — но игрок ничего не потратил, ему
  // просто ещё нечего атаковать. Показываем полный запас, иначе три медальона
  // гаснут и экран выглядит так, будто попытки уже сожжены.
  // Кап — с купленными попытками: иначе после покупки индикатор врёт «1/3»,
  // хотя реальный лимит уже 4 (сервер считает база + purchased).
  const attemptsCap = win.attacksPerWindow + (win.attacksPurchased || 0);
  const attemptsLeft = win.active ? win.attacksLeft : attemptsCap;
  const attempts = Array.from({ length: attemptsCap }, (_, i) => i < attemptsLeft);

  return (
    <div className="tab-content wb-tab">
      <div className="wb-stage" style={{ backgroundImage: `url(${STAGE_BG})` }}>
        {/* Ресурсы — в четырёх плитах наверху арта: золото, дерево, алмазы и
            осколки мирового босса (событийная валюта). */}
        <div className="wb-res">
          {[
            ['gold', resources.gold],
            ['wood', resources.wood],
            ['crystals', resources.crystals],
            ['shard', shards],
          ].map(([key, value]) => (
            <span key={key} className="wb-res__cell">
              <img src={key === 'shard' ? SHARD_ICON : RES_ICON_PATHS[key]} alt="" />
              <span>{fmt(Number(value) || 0)}</span>
            </span>
          ))}
        </div>

        {/* Кнопка возврата — часть сцены, а не плавающая плашка поверх арта */}
        <button type="button" className="wb-home" onClick={() => onHome?.()} aria-label={t('common.backHome')}>‹</button>

        {/* Досье — вопрос в правом верхнем углу, зеркально кнопке возврата.
            Повторным нажатием закрывается обратно в бой: отдельного «назад» у
            справки быть не должно. */}
        <button
          type="button"
          className={`wb-dossier-btn ${section === 'dossier' ? 'is-active' : ''}`}
          onClick={() => setSection(section === 'dossier' ? 'boss' : 'dossier')}
          aria-pressed={section === 'dossier'}
          aria-label={t('worldBoss.tab.dossier')}
          title={t('worldBoss.tab.dossier')}
        >
          ?
        </button>

        {/* Докупить попытку боя за алмазы (2.0.22): отдельной кнопкой под «?»,
            ярким цветом — раньше «+» сливался с фоном. Нажатие спрашивает
            подтверждение перед списанием алмазов. */}
        {section === 'boss' && win.active && (win.attacksPurchasable ?? 0) > 0 && (
          <button
            type="button"
            className={`wb-buy-fab ${editBoss ? 'is-editing' : ''}`}
            style={{ transform: `translate(${buyOffset.x}px, ${buyOffset.y}px)` }}
            disabled={!editBoss && (busy || (resources.crystals || 0) < (win.attackPurchaseCost || 0))}
            onPointerDown={onBuyPointerDown}
            onClick={() => { if (editBoss) return; buyAttempt(); }}
            title={editBoss ? t('worldBoss.editHint') : t('worldBoss.buyAttempt', { cost: win.attackPurchaseCost || 0, left: win.attacksPurchasable })}
          >
            <span className="wb-buy-fab__plus">+</span>
            <span className="wb-buy-fab__cost">
              <img className="wb-buy-fab__gem" src={RES_ICON_PATHS.crystals} alt="" />
              {win.attackPurchaseCost}
            </span>
          </button>
        )}

        {/* Заголовок — верхняя плита фона. «Призы» и «Рейтинг» открываются
            отдельными экранами, поэтому в плите стоит имя раздела. */}
        <h2 className="wb-title">{section === 'boss' ? t('worldBoss.title') : t(`worldBoss.tab.${section}`)}</h2>

        {section === 'boss' && (
          <>
            {/* Имя босса — свободная полоса под плитой заголовка, таймер — между
                красными стрелками фона */}
            <p className="wb-head__name">{bossName}</p>
            <p className="wb-head__timer">
              {win.active
                ? t('worldBoss.timeLeft', { time: clock(win.msLeft) })
                : t('worldBoss.windowSoon', { time: clock(win.msUntilNext) })}
            </p>

            {/* Рунный круг: арт босса внутри. В режиме правки — перетаскивается. */}
            <div
              className={`wb-ring ${editBoss ? 'is-editing' : ''}`}
              style={{ transform: `translate(${bossOffset.x}px, ${bossOffset.y}px)` }}
              onPointerDown={onBossPointerDown}
            >
              <img src={assetUrl(boss.art)} alt={bossName} className="wb-ring__art" draggable={false} />
              {editBoss && <span className="wb-ring__edit-hint">{t('worldBoss.editHint')}</span>}
            </div>

            <div className="wb-total">
              <span className="wb-total__label">{t('worldBoss.totalDamage')}</span>
              <b className="wb-total__value">{fmt(totalDamage)}</b>
            </div>

            <div className="wb-bar" data-testid="world-boss-bar">
              <div className="wb-bar__fill" style={{ width: `${Math.min(100, progressPct)}%` }} />
            </div>
            <div className="wb-bar__marks">
              {[25, 50, 75, 100].map((p) => <span key={p}>{p}%</span>)}
            </div>

            <div className="wb-stats">
              <span className="wb-stat"><small>{t('worldBoss.myDamage')}</small><b>{fmt(personal.damage)}</b></span>
              <span className="wb-stat"><small>{t('worldBoss.bestHit')}</small><b>{fmt(personal.best)}</b></span>
              <span className="wb-stat">
                <small>{t('worldBoss.myRank')}</small>
                <b>
                  {personal.rank ? `#${personal.rank}` : '—'}
                  {/* Дельта места за сегодня (localStorage): игрок видит, что
                      движение в живом рейтинге — норма, а не поломка. */}
                  {rankDelta !== null && rankDelta !== 0 && (
                    <small className={`wb-rank-delta ${rankDelta > 0 ? 'is-up' : 'is-down'}`}>
                      {rankDelta > 0 ? `▲${rankDelta}` : `▼${-rankDelta}`}
                    </small>
                  )}
                </b>
              </span>
            </div>

            {/* Медальоны попыток: сколько атак осталось в текущем окне */}
            <div className="wb-attempts" data-testid="world-boss-attempts">
              {attempts.map((available, i) => (
                <span key={i} className={`wb-attempt ${available ? 'is-ready' : 'is-spent'}`}>
                  <img src={ICON(`attempt-${i + 1}`)} alt="" />
                </span>
              ))}
            </div>
            <p className="wb-attempts__caption">
              {t('worldBoss.attempts', { left: attemptsLeft, max: attemptsCap })}
            </p>

            <button type="button" className={`wb-attack ${canAttack ? '' : 'is-locked'}`} disabled={!canAttack} onClick={attack}>
              {win.active ? t('worldBoss.attackBtn') : t('worldBoss.waitWindow')}
            </button>
          </>
        )}

        {section === 'dossier' && (
          <BossDossier boss={boss} upcoming={state.upcoming} t={t} />
        )}

        {section === 'rewards' && (
          <div className="wb-panel wb-panel--rewards">
            {/* Пороги считаются от дневной нормы урона по мощи отряда — без этой
                строки проценты в списке выглядят как проценты от HP босса. */}
            <p className="wb-panel__hint">{t('worldBoss.norm', { pct: personal.pct ?? 0 })}</p>
            {milestones.map((m) => (
              <div key={m.pct} className={`wb-milestone ${m.reached ? 'is-reached' : ''} ${m.claimed ? 'is-claimed' : ''}`}>
                <img src={ICON(MILESTONE_ICON[m.pct] || 'milestone-common')} alt="" />
                <div className="wb-milestone__body">
                  <b>{m.pct}%</b>
                  <small className="wb-milestone__loot">
                    {/* Иконки те же, что в верхних плитах и во всей игре: эмодзи
                        на разных устройствах рисуются по-разному и ломали строку. */}
                    {[
                      m.gold ? ['gold', RES_ICON_PATHS.gold, fmt(m.gold)] : null,
                      m.crystals ? ['crystals', RES_ICON_PATHS.crystals, m.crystals] : null,
                      m.summonCards ? ['cards', RES_ICON_PATHS.summonCards, m.summonCards] : null,
                      m.shards ? ['shard', SHARD_ICON, m.shards] : null,
                    ].filter(Boolean).map(([key, icon, value]) => (
                      <span key={key} className="wb-loot">
                        <img src={icon} alt="" />
                        {value}
                      </span>
                    ))}
                    {/* Сердца порогов 50%/100% (28.08): явное поле hearts,
                        иконки-файла у материала нет — эмодзи из каталога. */}
                    {m.hearts ? (
                      <span className="wb-loot" title={t('material.name.boss_heart')}>❤️‍🔥{m.hearts}</span>
                    ) : null}
                    {m.materials && Object.entries(m.materials).map(([r, n]) => (
                      <span key={r} className="wb-loot wb-loot--text">{t(`worldBoss.mat.${r}`, { n })}</span>
                    ))}
                  </small>
                </div>
                <span className="wb-milestone__state">{m.claimed ? '✓' : m.reached ? '●' : '🔒'}</span>
              </div>
            ))}
            <button type="button" className="wb-panel__cta" disabled={!claimable || busy} onClick={() => claim('/api/world-boss/claim')}>
              {t('worldBoss.claimMilestones')}
            </button>
          </div>
        )}

        {section === 'ranking' && (
          <div className="wb-panel wb-panel--ranking">
            {/* Итоги прошлых суток — игрок обязан сверить письмо с экраном,
                иначе «вечером был #6, утром письмо про #12» не объяснить
                (аудит «рейтинг меняется», 03.09). */}
            {previous && (
              <div className="wb-previous">
                <p className="wb-panel__hint">
                  {t('worldBoss.previousTitle', { date: previous.date })}
                  {previous.myRank
                    ? <> · {t('worldBoss.yourFinalRank', { rank: previous.myRank, n: previous.participants, dmg: fmt(previous.myDamage) })}</>
                    : <> · {t('worldBoss.rankTotal', { n: previous.participants })}</>}
                </p>
                <ol className="wb-ranking wb-ranking--previous">
                  {previous.top.map((row) => (
                    <li key={row.rank} className={row.isMe ? 'is-me' : ''}>
                      <span className="wb-ranking__place">#{row.rank}</span>
                      <span className="wb-ranking__name">{row.isMe ? t('worldBoss.you') : (row.name || t('hub.lordDefault'))}</span>
                      <span className="wb-ranking__dmg">{fmt(row.damage)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <p className="wb-panel__hint">
              {ranking.closed ? t('worldBoss.rankClosed') : t('worldBoss.rankLive')}
              {/* Сколько всего било босса: без этого «17-е место» ни о чём не
                  говорит — из десяти это плохо, из сотни хорошо. */}
              {ranking.total > 0 && <> · {t('worldBoss.rankTotal', { n: ranking.total })}</>}
            </p>
            <ol className="wb-ranking">
              {/* Сервер отдаёт имя лорда и флаг «это я»: внутренний id аккаунта
                  наружу не уходит. */}
              {ranking.top.map((row) => (
                <li key={row.rank} className={row.isMe ? 'is-me' : ''}>
                  <span className="wb-ranking__place">#{row.rank}</span>
                  <span className="wb-ranking__name">{row.isMe ? t('worldBoss.you') : (row.name || t('hub.lordDefault'))}</span>
                  <span className="wb-ranking__dmg">{fmt(row.damage)}</span>
                </li>
              ))}
              {!ranking.top.length && <li className="wb-ranking__empty">{t('worldBoss.rankEmpty')}</li>}
            </ol>

            {/* За что бороться: награда по занятому месту. Хвост (to = null) —
                все остальные участники. */}
            {!!ranking.rewards?.length && (
              <ul className="wb-rank-rewards">
                {ranking.rewards.map((r) => (
                  <li key={r.from}>
                    <span className="wb-rank-rewards__place">
                      {r.to === r.from ? `#${r.from}` : r.to ? `#${r.from}–${r.to}` : `#${r.from}+`}
                    </span>
                    <span className="wb-rank-rewards__loot">
                      {!!r.crystals && (
                        <span className="wb-loot"><img src={RES_ICON_PATHS.crystals} alt="" />{r.crystals}</span>
                      )}
                      {!!r.shards && (
                        <span className="wb-loot"><img src={SHARD_ICON} alt="" />{r.shards}</span>
                      )}
                      {/* Ресурсы за место (2.0.21): `res` — количество КАЖДОГО
                          из четырёх, поэтому рядом подписываем общий итог —
                          «×4» игрок в уме не считает. Рамка из наград убрана:
                          она держалась лишь до следующего рейтинга. */}
                      {!!r.res && (
                        <span className="wb-loot wb-loot--res" title={t('worldBoss.rankResHint')}>
                          <img src={RES_ICON_PATHS.gold} alt="" />
                          {fmt(r.res)} ×4
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {/* Кнопки здесь больше нет — и это не упрощение экрана.
                Она была заперта навсегда: включалась по ranking.closed, а этот
                флаг приходит из состояния ТЕКУЩИХ суток, которое не бывает
                закрытым ни в одну секунду — закрытие и смена даты происходят
                одним и тем же вызовом. Награды теперь уезжают почтой сами
                (backend/world-boss-payout.js), поэтому на экране остаётся то,
                что игроку и нужно знать: куда придёт приз. */}
            <p className="wb-panel__hint">{t('worldBoss.rankAuto')}</p>
          </div>
        )}

        {/* Нижние вкладки — три ячейки на фоне */}
        <div className="wb-tabs" role="tablist">
          {SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={section === s}
              className={`wb-tabs__btn ${section === s ? 'is-active' : ''}`}
              onClick={() => setSection(s)}
            >
              <img src={ICON(SECTION_ICON[s])} alt="" />
              <span>{t(`worldBoss.tab.${s}`)}</span>
            </button>
          ))}
        </div>
      </div>

      {msg && <p className="wb-msg">{msg}</p>}


      <BattleOverlay battle={battle} bossName={bossName} t={t} onClose={() => { setBattle(null); load(); }} />
    </div>
  );
}
