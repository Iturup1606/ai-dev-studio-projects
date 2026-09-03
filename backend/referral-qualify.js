/**
 * Квалификация реферала и выдача награды рефереру.
 *
 * Вынесено из server.js: корректность зависит от того, загружен ли реферер
 * в память текущего инстанса. На Vercel (KV, serverless) in-memory `users`
 * разрежен — чаще всего реферера в памяти НЕТ, и старый код молча терял
 * награду: referralPending гасился первой строкой qualifyReferral, а
 * `users[newUser.referredBy]` был undefined. Здесь pending не сбрасывается,
 * пока реферер не разрешён (догружен из KV или подтверждено его отсутствие).
 *
 * Гонка награды (фикс 2026-09-03): несколько рефералов одного реферера
 * квалифицируются одновременно на РАЗНЫХ инстансах. Plain-сейв реферера
 * (read-modify-write + CAS без retry) записывал только первую квалификацию,
 * остальные конфликтовали и глотались в console.warn — 3 друга, 1 награда
 * (tests/referral-reward-race.test.js). Теперь сейв — только через
 * saveSecondaryUser(referrerId, reapply): конфликт перечитывает свежую копию
 * и накладывает ТУ ЖЕ мутацию заново. Мутация идемпотентна по referralId
 * (журнал rewardedReferralIds — образец applyReferralCommission в
 * shop-routes.js с журналом по orderId), поэтому replay не задваивает выдачу.
 */
const { capReferralCrystals } = require('./economy-limits');
const { checkReferralMilestones } = require('./economy-features');

function createReferralQualifier(deps) {
  const {
    users,              // in-memory карта игроков инстанса
    findUser,           // async (userId) => user | null — догрузка из хранилища
    useKv,              // () => bool — true, если память инстанса разрежена (KV)
    saveDataToDisk,     // async (...userIds) — персист профиля приглашённого
    saveSecondaryUser,  // async (userId, reapply) => {ok} — CAS-запись чужого
    deliverRewardMail,  // (user, mail) => void
    bumpContestReferral, // (referrer) => void — конкурс «Кровавый Призыв»
    REFERRAL_REWARD_CRYSTALS,
    REFERRAL_REWARD_GOLD,
    ECON_SCALE,
    todayStr,           // () => 'YYYY-MM-DD' (UTC)
  } = deps;

  /**
   * Идемпотентная мутация награды рефереру за квалифицировавшегося newUser.
   * Вызывается и на in-memory копии, и (как reapply) на свежей копии после
   * CAS-конфликта — поэтому ВСЯ мутация строго внутри, ничего снаружи, а
   * журнал rewardedReferralIds отсекает повторное применение.
   * true — награда применена; false — отказ (сам/девайс/дубль по журналу).
   */
  function applyReferralReward(referrer, newUser) {
    if (!referrer || referrer.id === newUser.id) return false;

    const dev = String(newUser.guestDeviceId || '').trim();
    if (!Array.isArray(referrer.referralDevices)) referrer.referralDevices = [];
    if (dev) {
      if (dev === String(referrer.guestDeviceId || '').trim()) return false; // сам себя со своего девайса
      if (referrer.referralDevices.includes(dev)) return false;              // это устройство уже засчитано
    }

    if (!Array.isArray(referrer.rewardedReferralIds)) referrer.rewardedReferralIds = [];
    if (referrer.rewardedReferralIds.includes(newUser.id)) return false;   // за этого друга уже платили

    // Устройство прошло проверки — реферал НАСТОЯЩИЙ. Дальше он обязан быть
    // учтён везде, кроме собственно награды.
    if (dev) referrer.referralDevices.push(dev);
    referrer.referralCount = (referrer.referralCount || 0) + 1;
    // 1.9.40 (жалоба игроков «друг не добавляется в конкурс»): конкурс
    // «Кровавый Призыв» считается ДО дневного капа. Кап в 10 наград — защита
    // от фарма наградами, а не ограничение соревнования: раньше он стоял выше
    // по коду и одним `return` выбрасывал друга и из счётчика, и из конкурса.
    // Починить это было нельзя повтором — referralPending гасится первой
    // строкой settleReferral, и одиннадцатый друг терялся НАВСЕГДА.
    bumpContestReferral(referrer);

    const today = todayStr();
    if (referrer.referralRewardDay !== today) {
      referrer.referralRewardDay = today;
      referrer.referralRewardCount = 0;
    }
    // 1.9.44 (решение владельца): потолка засчитанных друзей в сутки больше
    // нет — сколько друзей прошли барьер, за столько и платим. Счётчик остался
    // для админ-панели и разбора жалоб, но награду он не режет.
    referrer.referralRewardCount = (referrer.referralRewardCount || 0) + 1;
    // 1.5.8: реф-награда приходит письмом с кнопкой «Забрать» (реферер обычно
    // офлайн в момент квалификации друга). Кап 💎 применяется при доставке.
    const refRewards = { crystals: 0, gold: 0, summonCards: 0 };
    refRewards.crystals += capReferralCrystals(referrer, REFERRAL_REWARD_CRYSTALS);
    refRewards.gold += REFERRAL_REWARD_GOLD * ECON_SCALE;
    checkReferralMilestones(referrer, (reward) => {
      if (reward.gold) refRewards.gold += reward.gold;
      if (reward.crystals) refRewards.crystals += capReferralCrystals(referrer, reward.crystals);
      if (reward.summonCards) refRewards.summonCards += reward.summonCards;
    });
    deliverRewardMail(referrer, { title: 'Награда за приглашённого друга', body: 'Ваш друг достиг нужного уровня — заберите награду!', rewards: refRewards, source: 'referral' });

    referrer.rewardedReferralIds.push(newUser.id);
    // Журнал — с потолком (как referralCommissionLedger, 200 записей).
    if (referrer.rewardedReferralIds.length > 200) {
      referrer.rewardedReferralIds = referrer.rewardedReferralIds.slice(-200);
    }
    return true;
  }

  // Срабатывает один раз, независимо от исхода (дедуп/кап тоже «срабатывание»).
  async function settleReferral(newUser, referrer) {
    newUser.referralPending = false;
    if (!referrer || referrer.id === newUser.id) return;

    applyReferralReward(referrer, newUser);
    // Сейв реферера — ТОЛЬКО через saveSecondaryUser: при CAS-конфликте свежая
    // копия перечитывается и та же идемпотентная мутация накладывается через
    // reapply (§18). Plain saveDataToDisk(referredBy) затирал параллельные
    // квалификации других инстансов, а ошибка глоталась console.warn'ом.
    if (typeof saveSecondaryUser === 'function') {
      const saved = await saveSecondaryUser(newUser.referredBy, (fresh) => applyReferralReward(fresh, newUser));
      if (saved && saved.ok === false) {
        console.warn('⚠️  qualifyReferral: реферер не сохранился даже после retry', newUser.referredBy);
      }
    }
  }

  /**
   * Точка входа из addLordXpServer (синхронный игровой путь — не блокируем).
   * Реферер не в памяти (холодный KV-инстанс) → догружаем асинхронно;
   * referralPending остаётся true до разрешения, поэтому при сбое загрузки
   * квалификация повторится на следующем начислении опыта Лорда.
   */
  function qualifyReferral(newUser) {
    if (!newUser?.referralPending) return;
    const referrer = users[newUser.referredBy];
    if (referrer) {
      // settleReferral — async (сейв реферера внутри), игровой путь не ждём.
      settleReferral(newUser, referrer)
        .then(() => saveDataToDisk(newUser.id))
        .catch((e) => console.warn('⚠️  qualifyReferral:', e.message));
      return;
    }
    if (!useKv()) {
      // file-mode: вся карта игроков в памяти — реферера просто не существует.
      newUser.referralPending = false;
      return;
    }
    findUser(newUser.referredBy)
      .then(async (loaded) => {
        if (loaded && newUser.referralPending) await settleReferral(newUser, loaded);
        else newUser.referralPending = false; // реферер удалён — гасим связь
        return saveDataToDisk(newUser.id);
      })
      .catch((e) => console.warn('⚠️  qualifyReferral: загрузка реферера:', e.message));
  }

  return { qualifyReferral, settleReferral };
}

module.exports = { createReferralQualifier };
