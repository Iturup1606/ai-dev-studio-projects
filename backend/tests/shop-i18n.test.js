const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

const LOCALES = path.join(__dirname, '..', '..', 'frontend', 'src', 'i18n', 'locales');
const CYRILLIC = /[Ѐ-ӿ]/;

const load = (locale) => import(pathToFileURL(path.join(LOCALES, `${locale}.js`)).href).then((m) => m.default);

/** Flatten to ['products.founder_pack.name', ...] so failures name the exact key. */
function flatten(node, prefix = '') {
  return Object.entries(node).flatMap(([k, v]) => (
    v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]
  ));
}

describe('shop localization', () => {
  it('ships a shop dictionary in every locale', async () => {
    for (const locale of ['ru', 'en', 'zh']) {
      const dict = await load(locale);
      assert.ok(dict.shop, `${locale}.js has no shop section`);
    }
  });

  it('has no Cyrillic left in the EN and ZH shop dictionaries', async () => {
    for (const locale of ['en', 'zh']) {
      const dict = await load(locale);
      const dirty = flatten(dict.shop)
        .filter(([, v]) => typeof v === 'string' && CYRILLIC.test(v))
        .map(([k, v]) => `  shop.${k} = ${JSON.stringify(v)}`);
      assert.equal(
        dirty.length, 0,
        `${locale}.js still has Russian text in the shop:\n${dirty.join('\n')}`
      );
    }
  });

  it('keeps the shop key structure identical across locales', async () => {
    const [ru, en, zh] = await Promise.all(['ru', 'en', 'zh'].map(load));
    const keys = (d) => flatten(d.shop).map(([k]) => k).sort();
    assert.deepEqual(keys(en), keys(ru), 'en.js shop keys drifted from ru.js');
    assert.deepEqual(keys(zh), keys(ru), 'zh.js shop keys drifted from ru.js');
  });

  it('has no Russian literals left in the shop components', async () => {
    const fs = require('fs');
    const SRC = path.join(__dirname, '..', '..', 'frontend', 'src');
    const files = [
      'components/RealShopPanel.jsx',
      'components/RealShopRow.jsx',
      'components/RealShopPurchaseSuccess.jsx',
      'components/RealShopRewardPopover.jsx',
      'components/MyOrdersPanel.jsx',
      'components/PurchaseHistorySection.jsx',
      'tabs/ShopTab.jsx',
    ];
    const offenders = [];
    for (const rel of files) {
      const lines = fs.readFileSync(path.join(SRC, rel), 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        // Comments may stay Russian — only what can reach the screen matters.
        const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
        if (CYRILLIC.test(code)) offenders.push(`  ${rel}:${i + 1} ${line.trim()}`);
      });
    }
    assert.equal(
      offenders.length, 0,
      `shop components must pull text from i18n, not hardcode Russian:\n${offenders.join('\n')}`
    );
  });

  it('covers every catalog product, retired ones included', async () => {
    const { REAL_SHOP_CATALOG } = require('../shop-catalog');
    const products = Array.isArray(REAL_SHOP_CATALOG) ? REAL_SHOP_CATALOG : Object.values(REAL_SHOP_CATALOG);
    for (const locale of ['ru', 'en', 'zh']) {
      const dict = await load(locale);
      for (const p of products) {
        const entry = dict.shop.products[p.productId];
        assert.ok(entry, `${locale}.js is missing shop.products.${p.productId}`);
        assert.ok(entry.name, `${locale}.js has an empty name for ${p.productId}`);
      }
    }
  });
});
