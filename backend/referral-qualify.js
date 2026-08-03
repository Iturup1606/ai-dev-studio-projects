/**
 * Квалификация реферала и выдача награды рефереру.
 *
 * Вынесено из server.js: корректность зависит от того, загружен ли реферер
 * в память текущего инстанса. На Vercel (KV, serverless) in-memory `users`
 * разрежен — чаще всего реферера в памяти НЕТ, и старый код молча терял
 * награду: referralPending гасился первой строкой qualifyReferral, а
 * `users[newUser.referredBy]` был undefined. Здесь pending не сбрасывается,
 * пока реферер не разрешён (догружен из KV или подтверждено его отсутствие).
 */
const { capReferralCrystals } = require('./economy-limits');
const { checkReferralMilestones } = require('./economy-features');

function createReferralQualifier(deps) {
  const {
    users,              // in-memory карта игроков инстанса
    findUser,           // async (userId) => user | null — догрузка из хранилища
    useKv,              // () => bool — true, если память инстанса разрежена (KV)
    saveDataToDisk,     // async (...userIds) — персист после асинхронной выдачи
    deliverRewardMail,  // (user, mail) => void
    bumpContestReferral, // (referrer) => void — конкурс «Кровавый Призыв»
    REFERRAL_REWARD_CRYSTALS,
    REFERRAL_REWARD_GOLD,
    ECON_SCALE,
    todayStr,           // () => 'YYYY-MM-DD' (UTC)
  } = deps;

  // Синхронная часть: реферер в памяти — засчитываем и выдаём награду.
  // Срабатывает один раз, независимо от исхода (дедуп/кап тоже «срабатывание»).
  function settleReferral(newUser, referrer) {
    newUser.referralPending = false;
    if (!referrer || referrer.id === newUser.id) return;

    const dev = String(newUser.guestDeviceId || '').trim();
    if (!Array.isArray(referrer.referralDevices)) referrer.referralDevices = [];
    if (dev) {
      if (dev === String(referrer.guestDeviceId || '').trim()) return; // сам себя со своего девайса
      if (referrer.referralDevices.includes(dev)) return;              // это устройство уже засчитано
    }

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
      settleReferral(newUser, referrer);
      // Реферер — не автор запроса: сейв текущего роута персистит только
      // acting user, поэтому mailbox/счётчики реферера сохраняем явно. Иначе
      // на KV награда жила лишь в памяти инстанса и терялась на cold start.
      Promise.resolve(saveDataToDisk(newUser.id, newUser.referredBy))
        .catch((e) => console.warn('⚠️  qualifyReferral: сохранение реферера:', e.message));
      return;
    }
    if (!useKv()) {
      // file-mode: вся карта игроков в памяти — реферера просто не существует.
      newUser.referralPending = false;
      return;
    }
    findUser(newUser.referredBy)
      .then((loaded) => {
        if (loaded && newUser.referralPending) settleReferral(newUser, loaded);
        else newUser.referralPending = false; // реферер удалён — гасим связь
        return saveDataToDisk(newUser.id, newUser.referredBy);
      })
      .catch((e) => console.warn('⚠️  qualifyReferral: загрузка реферера:', e.message));
  }

  return { qualifyReferral, settleReferral };
}

module.exports = { createReferralQualifier };
