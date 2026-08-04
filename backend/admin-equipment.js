/**
 * Аудит экипировки после конвертации v2→v3 (1.9.1, коммит 219dd27 от 30.07).
 *
 * Зачем: игроки сообщают о просадке мощи. У Токаря (guest_10000147) мификов нет,
 * значит нерф 8aab83d ни при чём, и главный подозреваемый — конвертация.
 *
 * Чего этот аудит НЕ делает и не может: пересчитать, чем предмет был до
 * миграции. `migrateFlatRollToPercent` перезаписывает props новыми процентными
 * значениями, старые плоские не сохраняются нигде, снимка профилей до 30.07
 * нет. Детерминированность сида работает только вперёд: itemUid → новый ролл.
 *
 * Что аудит даёт вместо этого:
 *  1. поимённый расклад одного игрока (мощь по героям, доля экипировки, сколько
 *     предметов с меткой `migratedFrom`);
 *  2. масштаб: сколько профилей и предметов прошли конвертацию;
 *  3. КОГОРТЫ: мощь конвертированных предметов против скрафченных после
 *     миграции. Обе ветки зовут один и тот же `rollPercentProps`, поэтому
 *     ожидание — распределения совпадают. Если так, просадка мощи это смена
 *     шкалы 1.9.1 у всех владельцев экипировки, а не порча вещей конкретных
 *     людей. Сравниваем распределения целиком (медиана, квартили, худшие
 *     случаи), а не средние: средние совпадут и при длинном хвосте плохих
 *     роллов у одной когорты.
 *
 * Только чтение. Сырые профили наружу не отдаются — только агрегаты и
 * обезличенные строки. Роут админский, в PUBLIC_API_PATHS его нет.
 */

/** Перцентиль по возрастающему массиву (линейная интерполяция). */
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return Math.round(sorted[lo]);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

/** Распределение целиком, а не одно среднее. */
function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { count: 0 };
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: n,
    min: Math.round(sorted[0]),
    p10: percentile(sorted, 0.10),
    q1: percentile(sorted, 0.25),
    median: percentile(sorted, 0.50),
    q3: percentile(sorted, 0.75),
    p90: percentile(sorted, 0.90),
    max: Math.round(sorted[n - 1]),
    mean: Math.round(sum / n),
    // Худшие случаи показываем отдельно: длинный хвост не виден по среднему.
    worst5: sorted.slice(0, 5).map(Math.round),
  };
}

/** Роллы игрока в едином виде независимо от того, где они лежат. */
function rollsOf(user) {
  const out = [];
  const push = (roll, source) => {
    if (!roll || typeof roll !== 'object') return;
    out.push({
      itemUid: roll.itemUid || null,
      recipeId: roll.recipeId || roll.itemId || roll.id || null,
      v: roll.v ?? null,
      migratedFrom: roll.migratedFrom ?? null,
      power: Number(roll.power) || 0,
      reqLevel: Number(roll.reqLevel) || null,
      rarity: roll.rarity || null,
      source,
    });
  };
  const rolls = user?.equipmentRolls;
  if (rolls && typeof rolls === 'object') {
    for (const r of Object.values(rolls)) push(r, 'rolls');
  }
  // Роллы, вшитые в надетые предметы героев (старый формат хранения).
  for (const hero of user?.heroes || []) {
    const gear = hero?.gear;
    if (!gear || typeof gear !== 'object') continue;
    for (const slot of Object.values(gear)) {
      if (slot && typeof slot === 'object' && (slot.roll || slot.props)) push(slot.roll || slot, 'gear');
    }
  }
  return out;
}

function registerAdminEquipmentRoutes(app, deps) {
  const {
    adminAuth, storage, users, loadAdminUsers, heroPowerParts, guardAsync,
  } = deps;

  /** Поимённый расклад одного игрока: мощь по героям + его предметы. */
  app.get('/api/admin/equipment/audit/:userId', adminAuth, guardAsync(async (req, res) => {
    const userId = String(req.params.userId || '');
    const user = users[userId] || (storage.loadUser ? await storage.loadUser(userId) : null);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });

    const heroes = (user.heroes || []).map((h) => {
      let parts = null;
      try { parts = heroPowerParts(h, user); } catch (e) { parts = { error: e.message }; }
      return {
        templateId: h.templateId || h.id || null,
        rarity: h.rarity || null,
        level: h.level || null,
        stars: h.stars || null,
        // powerParts как есть: видно, сколько мощи от базы, уровня, звёзд,
        // экспертизы и сколько именно от экипировки.
        powerParts: parts,
      };
    });
    const rolls = rollsOf(user);
    const migrated = rolls.filter((r) => r.migratedFrom != null);
    const equipPower = rolls.reduce((a, r) => a + r.power, 0);
    const totalPower = heroes.reduce((a, h) => a + (Number(h.powerParts?.total) || 0), 0);

    return res.json({
      ok: true,
      userId,
      lordLevel: user.lordLevel || null,
      heroesCount: heroes.length,
      heroes,
      equipment: {
        itemsTotal: rolls.length,
        migratedCount: migrated.length,
        migratedShare: rolls.length ? Number((migrated.length / rolls.length).toFixed(3)) : 0,
        powerFromEquipment: Math.round(equipPower),
        powerTotal: Math.round(totalPower),
        equipmentShare: totalPower ? Number((equipPower / totalPower).toFixed(3)) : 0,
        byVersion: rolls.reduce((acc, r) => {
          const key = `v${r.v ?? '?'}${r.migratedFrom != null ? ` (из v${r.migratedFrom})` : ''}`;
          acc[key] = (acc[key] || 0) + 1;
          return acc;
        }, {}),
      },
    });
  }));

  /**
   * Масштаб + когорты по всей базе. Профили читаются существующим
   * loadAdminUsers → storage.loadAllUsers, который уже ходит чанкованным mget
   * (ALL_USERS_CHUNK_SIZE=20, дробление чанка при отказе) — лимит Upstash 10 МБ
   * этим и закрыт, отдельного велосипеда не заводим.
   */
  app.get('/api/admin/equipment/audit', adminAuth, guardAsync(async (req, res) => {
    const src = await loadAdminUsers(storage, users, 'equipment-audit');
    const all = Object.values(src.map || {});

    let profilesWithItems = 0;
    let profilesMigrated = 0;
    let itemsTotal = 0;
    const migratedPowers = [];
    const freshPowers = [];
    // Сопоставимость: сравниваем внутри одного рецепта, иначе «меч против
    // кольца» даст разницу, не имеющую отношения к конвертации.
    const byRecipe = new Map();

    // Активность после конвертации: если у кого больше конвертированного
    // снаряжения, тот стал реже заходить — эффект уже стоил нам игроков.
    const MIGRATION_AT = Date.parse('2026-07-30T00:00:00Z');
    const nowTs = Date.now();
    const buckets = {
      none: [], low: [], mid: [], high: [],
    };

    for (const user of all) {
      const rolls = rollsOf(user);
      if (!rolls.length) continue;
      profilesWithItems += 1;
      itemsTotal += rolls.length;
      let hasMigrated = false;
      for (const r of rolls) {
        if (!r.power) continue;
        const migrated = r.migratedFrom != null;
        if (migrated) hasMigrated = true;
        (migrated ? migratedPowers : freshPowers).push(r.power);
        if (r.recipeId) {
          if (!byRecipe.has(r.recipeId)) byRecipe.set(r.recipeId, { migrated: [], fresh: [] });
          byRecipe.get(r.recipeId)[migrated ? 'migrated' : 'fresh'].push(r.power);
        }
      }
      if (hasMigrated) profilesMigrated += 1;

      const share = rolls.length
        ? rolls.filter((r) => r.migratedFrom != null).length / rolls.length : 0;
      const lastActive = Number(user?.lastActive || user?.lastUpdate || 0) || null;
      const row = {
        daysSinceActive: lastActive ? (nowTs - lastActive) / 86400000 : null,
        activeAfterMigration: lastActive ? lastActive > MIGRATION_AT : null,
      };
      if (share === 0) buckets.none.push(row);
      else if (share < 0.25) buckets.low.push(row);
      else if (share <= 0.75) buckets.mid.push(row);
      else buckets.high.push(row);
    }

    const activityOf = (rows) => {
      const known = rows.filter((r) => r.daysSinceActive != null);
      const days = known.map((r) => r.daysSinceActive);
      return {
        players: rows.length,
        withActivityData: known.length,
        activeAfterMigrationPct: known.length
          ? Number(((known.filter((r) => r.activeAfterMigration).length / known.length) * 100).toFixed(1)) : null,
        activeLast7dPct: known.length
          ? Number(((known.filter((r) => r.daysSinceActive <= 7).length / known.length) * 100).toFixed(1)) : null,
        medianDaysSinceActive: known.length ? percentile([...days].sort((a, b) => a - b), 0.5) : null,
      };
    };

    // Порецептное сравнение — только там, где обе когорты представлены.
    const perRecipe = [];
    for (const [recipeId, sets] of byRecipe) {
      if (sets.migrated.length < 3 || sets.fresh.length < 3) continue;
      const m = distribution(sets.migrated);
      const f = distribution(sets.fresh);
      perRecipe.push({
        recipeId,
        migrated: { count: m.count, median: m.median, q1: m.q1, q3: m.q3, min: m.min },
        fresh: { count: f.count, median: f.median, q1: f.q1, q3: f.q3, min: f.min },
        medianDeltaPct: f.median ? Number((((m.median - f.median) / f.median) * 100).toFixed(1)) : null,
      });
    }
    perRecipe.sort((a, b) => (a.medianDeltaPct ?? 0) - (b.medianDeltaPct ?? 0));

    return res.json({
      ok: true,
      scale: {
        profilesTotal: all.length,
        profilesWithItems,
        profilesMigrated,
        migratedShareOfProfiles: profilesWithItems
          ? Number((profilesMigrated / profilesWithItems).toFixed(3)) : 0,
        itemsTotal,
        itemsMigrated: migratedPowers.length,
        itemsFresh: freshPowers.length,
        migratedShareOfItems: itemsTotal
          ? Number((migratedPowers.length / itemsTotal).toFixed(3)) : 0,
      },
      cohorts: {
        migrated: distribution(migratedPowers),
        fresh: distribution(freshPowers),
      },
      perRecipe: perRecipe.slice(0, 20),
      // Корреляция «доля конвертированного снаряжения → активность после 30.07».
      // Ровный ряд по корзинам = эффект на удержание не виден; проседающая
      // активность у high = конвертация уже стоила игроков.
      activityByMigratedShare: {
        none_0: activityOf(buckets.none),
        low_under25: activityOf(buckets.low),
        mid_25_75: activityOf(buckets.mid),
        high_over75: activityOf(buckets.high),
      },
      // Ноль предметов должен быть отличим от «искали не в том поле»: на
      // локальном снимке роллов нет вовсе, и без этой диагностики нулевой
      // результат на проде читался бы как «конвертации не было».
      shapeSeen: (() => {
        let rollsField = 0; let gearField = 0; let inventoryField = 0;
        for (const u of all) {
          // Считаем ТОЛЬКО непустое содержимое: у слотов gear ключи есть всегда
          // (weapon/armor/helm/boots/ring), но обычно они null. Первая версия
          // этой диагностики считала сам факт ключей и отрапортовала 548
          // профилей «с экипировкой» там, где предметов нет вовсе.
          if (u?.equipmentRolls && Object.values(u.equipmentRolls).some(Boolean)) rollsField += 1;
          if ((u?.heroes || []).some((h) => Object.values(h?.gear || {}).some(Boolean))) gearField += 1;
          if (Array.isArray(u?.equipmentInventory) && u.equipmentInventory.length) inventoryField += 1;
        }
        return { equipmentRolls: rollsField, heroGear: gearField, equipmentInventory: inventoryField };
      })(),
      dataQuality: {
        source: src.source,
        complete: src.complete,
        loaded: src.loaded,
        failedChunks: src.failedChunks,
      },
    });
  }));
}

module.exports = { registerAdminEquipmentRoutes, distribution, percentile, rollsOf };
