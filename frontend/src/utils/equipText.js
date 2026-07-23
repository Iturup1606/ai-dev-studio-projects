// Локализация названий и класса-принадлежности экипировки.
// Данные (equipment.json) хранят русские name/affinityLabel как фолбэк;
// ключи строятся из английского id/affinity — en/ru заданы, zh падает в en.

export function equipName(t, item) {
  if (!item) return '';
  const key = item.id ? `equip.name.${item.id}` : null;
  return key && t(key) !== key ? t(key) : (item.name || '');
}

export function equipAffinityLabel(t, item) {
  const a = item?.affinity;
  const key = a ? `equip.affinity.${a}` : null;
  return key && t(key) !== key ? t(key) : (item?.affinityLabel || '');
}

// Материалы крафта: бэкенд craftConfig отдаёт русские name/description без
// ключей — переводим по id через material.name.* / material.desc.*.
export function materialName(t, id, fallback) {
  const key = id ? `material.name.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || id || '');
}

export function materialDesc(t, id, fallback) {
  const key = id ? `material.desc.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || '');
}

// Крафт-рецепты (расходники): ключи recipe.name.* / recipe.desc.* / crafted.desc.*.
export function recipeName(t, id, fallback) {
  const key = id ? `recipe.name.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || id || '');
}

export function recipeDesc(t, id, fallback) {
  const key = id ? `recipe.desc.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || '');
}

export function craftedEffect(t, id, fallback) {
  const key = id ? `crafted.desc.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || '');
}

// Амулеты: name статичный, desc — шаблон с {n} (значение эффекта descValue с бэка).
export function amuletName(t, id, fallback) {
  const key = id ? `amulet.name.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || id || '');
}

export function amuletDesc(t, item) {
  const key = item?.id ? `amulet.desc.${item.id}` : null;
  return key && t(key, { n: item.descValue }) !== key
    ? t(key, { n: item.descValue })
    : (item?.desc || '');
}

export function amuletBonus(t, id, fallback) {
  const key = id ? `amulet.bonus.${id}` : null;
  return key && t(key) !== key ? t(key) : (fallback || '');
}

// Таланты дерева мастерства: имя/описание по id (bonus «+5%» уже нейтрален).
export function talentName(t, node) {
  const key = node?.id ? `expertise.talent.${node.id}.name` : null;
  return key && t(key) !== key ? t(key) : (node?.name || node?.id || '');
}

export function talentDesc(t, node) {
  const key = node?.id ? `expertise.talent.${node.id}.desc` : null;
  return key && t(key) !== key ? t(key) : (node?.description || '');
}
