import { useEffect, useMemo, useState } from "react";

const enemies = [
  { name: "Лесной слизень", hp: 35, attack: 4, rewardGold: 8, rewardExp: 10, emoji: "🟢" },
  { name: "Пещерный гоблин", hp: 55, attack: 7, rewardGold: 14, rewardExp: 18, emoji: "👺" },
  { name: "Тёмный волк", hp: 80, attack: 10, rewardGold: 22, rewardExp: 28, emoji: "🐺" },
  { name: "Огненный голем", hp: 120, attack: 14, rewardGold: 35, rewardExp: 45, emoji: "🔥" }
];

const defaultHero = {
  name: "Рыцарь",
  level: 1,
  exp: 0,
  gold: 0,
  hp: 100,
  maxHp: 100,
  attack: 12,
  defense: 2,
  potions: 2,
  wins: 0
};

function getRandomEnemy(heroLevel) {
  const base = enemies[Math.min(enemies.length - 1, Math.floor((heroLevel - 1) / 2))];
  const scale = 1 + heroLevel * 0.12;

  return {
    ...base,
    maxHp: Math.round(base.hp * scale),
    hp: Math.round(base.hp * scale),
    attack: Math.round(base.attack * scale),
    rewardGold: Math.round(base.rewardGold * scale),
    rewardExp: Math.round(base.rewardExp * scale)
  };
}

export default function App() {
  const [hero, setHero] = useState(() => {
    const saved = localStorage.getItem("hero-mob-rpg-save");
    return saved ? JSON.parse(saved) : defaultHero;
  });

  const [enemy, setEnemy] = useState(() => getRandomEnemy(hero.level));
  const [log, setLog] = useState(["Добро пожаловать в Hero Mob RPG. Победи мобов и прокачай героя."]);

  useEffect(() => {
    localStorage.setItem("hero-mob-rpg-save", JSON.stringify(hero));
  }, [hero]);

  const nextLevelExp = useMemo(() => hero.level * 50, [hero.level]);

  function addLog(message) {
    setLog((prev) => [message, ...prev].slice(0, 5));
  }

  function spawnEnemy() {
    const newEnemy = getRandomEnemy(hero.level);
    setEnemy(newEnemy);
    addLog(`Появился новый враг: ${newEnemy.name}`);
  }

  function attackEnemy() {
    if (hero.hp <= 0) {
      addLog("Герой без сил. Используй лечение или сброс.");
      return;
    }

    const heroDamage = Math.max(1, hero.attack + Math.floor(Math.random() * 6));
    const enemyHpAfterHit = Math.max(0, enemy.hp - heroDamage);

    if (enemyHpAfterHit <= 0) {
      const gainedExp = enemy.rewardExp;
      const gainedGold = enemy.rewardGold;

      setHero((prev) => {
        let updated = {
          ...prev,
          exp: prev.exp + gainedExp,
          gold: prev.gold + gainedGold,
          wins: prev.wins + 1
        };

        if (updated.exp >= updated.level * 50) {
          updated.exp = updated.exp - updated.level * 50;
          updated.level += 1;
          updated.maxHp += 18;
          updated.hp = updated.maxHp;
          updated.attack += 4;
          updated.defense += 1;
          addLog(`Уровень повышен. Теперь герой ${updated.level} уровня.`);
        }

        return updated;
      });

      addLog(`Победа. Получено ${gainedGold} золота и ${gainedExp} опыта.`);
      setTimeout(spawnEnemy, 350);
      return;
    }

    const enemyDamage = Math.max(1, enemy.attack - hero.defense + Math.floor(Math.random() * 4));

    setEnemy((prev) => ({
      ...prev,
      hp: enemyHpAfterHit
    }));

    setHero((prev) => ({
      ...prev,
      hp: Math.max(0, prev.hp - enemyDamage)
    }));

    addLog(`Ты ударил на ${heroDamage}. Враг ответил на ${enemyDamage}.`);
  }

  function healHero() {
    if (hero.potions <= 0) {
      addLog("Зелья закончились.");
      return;
    }

    setHero((prev) => ({
      ...prev,
      potions: prev.potions - 1,
      hp: Math.min(prev.maxHp, prev.hp + 45)
    }));

    addLog("Герой восстановил здоровье.");
  }

  function upgradeAttack() {
    if (hero.gold < 25) {
      addLog("Нужно 25 золота для улучшения атаки.");
      return;
    }

    setHero((prev) => ({
      ...prev,
      gold: prev.gold - 25,
      attack: prev.attack + 3
    }));

    addLog("Атака улучшена.");
  }

  function upgradeDefense() {
    if (hero.gold < 20) {
      addLog("Нужно 20 золота для улучшения защиты.");
      return;
    }

    setHero((prev) => ({
      ...prev,
      gold: prev.gold - 20,
      defense: prev.defense + 1
    }));

    addLog("Защита улучшена.");
  }

  function resetGame() {
    localStorage.removeItem("hero-mob-rpg-save");
    setHero(defaultHero);
    setEnemy(getRandomEnemy(1));
    setLog(["Прогресс сброшен. Новый герой готов к бою."]);
  }

  return (
    <main className="app">
      <section className="hero-screen">
        <div className="top-panel">
          <div>
            <p className="label">Telegram Mini App</p>
            <h1>Hero Mob RPG</h1>
          </div>
          <button className="ghost-btn" onClick={resetGame}>Сброс</button>
        </div>

        <div className="arena">
          <div className="card hero-card">
            <div className="avatar">🛡️</div>
            <h2>{hero.name}</h2>
            <p>Уровень {hero.level}</p>
            <div className="bar">
              <span style={{ width: `${(hero.hp / hero.maxHp) * 100}%` }} />
            </div>
            <small>HP {hero.hp} / {hero.maxHp}</small>
          </div>

          <div className="versus">VS</div>

          <div className="card enemy-card">
            <div className="avatar">{enemy.emoji}</div>
            <h2>{enemy.name}</h2>
            <p>Атака {enemy.attack}</p>
            <div className="bar enemy-bar">
              <span style={{ width: `${(enemy.hp / enemy.maxHp) * 100}%` }} />
            </div>
            <small>HP {enemy.hp} / {enemy.maxHp}</small>
          </div>
        </div>

        <div className="stats-grid">
          <div>⚔️ Атака: <b>{hero.attack}</b></div>
          <div>🛡️ Защита: <b>{hero.defense}</b></div>
          <div>⭐ Опыт: <b>{hero.exp}/{nextLevelExp}</b></div>
          <div>🪙 Золото: <b>{hero.gold}</b></div>
          <div>🧪 Зелья: <b>{hero.potions}</b></div>
          <div>🏆 Победы: <b>{hero.wins}</b></div>
        </div>

        <div className="actions">
          <button onClick={attackEnemy}>Атаковать</button>
          <button onClick={healHero}>Лечение</button>
          <button onClick={upgradeAttack}>+ Атака 25🪙</button>
          <button onClick={upgradeDefense}>+ Защита 20🪙</button>
        </div>

        <div className="log">
          <h3>Журнал боя</h3>
          {log.map((item, index) => (
            <p key={index}>{item}</p>
          ))}
        </div>
      </section>
    </main>
  );
}
