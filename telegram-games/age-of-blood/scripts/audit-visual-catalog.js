/* Visual asset audit. Run from the project root with: node scripts/audit-visual-catalog.js */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const catalogPath = path.join(root, 'frontend', 'src', 'data', 'visual-catalog.json');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const errors = [];
const seenIds = new Set();

function checkEntry(group, id, entry, field = 'iconPath') {
  if (field === 'iconPath' || field === 'imagePath' || field === 'portrait') {
    if (seenIds.has(`${group}:${id}`)) errors.push(`duplicate id: ${group}:${id}`);
    seenIds.add(`${group}:${id}`);
  }
  const value = entry?.[field];
  if (!value || !value.startsWith('/')) errors.push(`${group}:${id} missing ${field}`);
  if (value) {
    const file = path.join(root, 'frontend', 'public', value.replace(/^\//, '').split('?')[0]);
    if (!fs.existsSync(file)) errors.push(`${group}:${id} missing file: ${value}`);
    else if (fs.statSync(file).size === 0) errors.push(`${group}:${id} empty file: ${value}`);
  }
}

for (const [id, entry] of Object.entries(catalog.resources || {})) checkEntry('resource', id, entry);
for (const [id, entry] of Object.entries(catalog.materials || {})) checkEntry('material', id, entry);
for (const [id, entry] of Object.entries(catalog.shopItems || {})) checkEntry('shop', id, entry, 'imagePath');
for (const [id, entry] of Object.entries(catalog.monsters || {})) {
  checkEntry('monster', id, entry, 'portrait');
  checkEntry('monster', id, entry, 'battleSprite');
}
for (const [floor, asset] of Object.entries(catalog.bossFloors || {})) {
  const file = path.join(root, 'frontend', 'public', asset.replace(/^\//, ''));
  if (!fs.existsSync(file)) errors.push(`boss floor ${floor} missing file: ${asset}`);
  if (Number(floor) % 10 !== 0) errors.push(`boss floor is not a multiple of 10: ${floor}`);
}

if (errors.length) {
  console.error(`Visual catalog audit failed (${errors.length})`);
  errors.forEach((error) => console.error(`- ${error}`));
  process.exitCode = 1;
} else {
  const counts = Object.fromEntries(Object.entries(catalog).map(([key, value]) => [key, Object.keys(value || {}).length]));
  console.log('Visual catalog audit passed');
  console.log(JSON.stringify(counts));
}
