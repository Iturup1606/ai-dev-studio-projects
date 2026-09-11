import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pkg from './package.json' assert { type: 'json' };

/**
 * Версии картинок движка боя (public/arena/assets): хэш содержимого каждого
 * файла вписывается в dist/arena/index.html как window.BA_ASSET_VER, движок
 * добавляет ?v=хэш к адресу листа, а vercel.json отдаёт такие адреса с годовым
 * кэшем. Лист перерисовали — хэш сменился, адрес новый, старый кэш не мешает.
 */
function arenaAssetVersions() {
  let outDir = 'dist';
  const IMG_RE = /\.(webp|png|jpe?g|gif)$/i;
  const walk = (dir, rel, out) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r, out);
      else if (IMG_RE.test(e.name)) out[`assets/${r}`] = createHash('md5').update(readFileSync(p)).digest('hex').slice(0, 10);
    }
    return out;
  };
  return {
    name: 'arena-asset-versions',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() {
      const arena = join(outDir, 'arena');
      const html = join(arena, 'index.html');
      if (!existsSync(html) || !existsSync(join(arena, 'assets'))) return;
      const map = walk(join(arena, 'assets'), '', {});
      const src = readFileSync(html, 'utf8');
      const marker = '<script type="module" src="engine.js';
      if (!src.includes(marker)) { this.warn('arena/index.html: нет тега engine.js — версии картинок не вписаны'); return; }
      const tag = `<script>window.BA_ASSET_VER=${JSON.stringify(map)};</script>\n`;
      writeFileSync(html, src.replace(marker, tag + marker));
    },
  };
}

const API_TARGET = process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3001';
// Версия приложения — из package.json, показывается игроку на экране входа (1.5.8).
const APP_VERSION = pkg.version;

/** Shell-only precache — scene/UI art loads on demand via runtime cache. */
const PWA_PRECACHE = [
  'index.html',
  'assets/index-*.js',
  'assets/vendor-react-*.js',
  'assets/vendor-*.js',
  'assets/index-*.css',
  'assets/vendor-fonts-*.css',
  'images/ui/loading-background.webp',
  'images/ui/nav/nav-heroes.webp',
  'images/ui/nav/nav-map.webp',
  'images/ui/nav/nav-chest.webp',
  'images/ui/nav/nav-rating.webp',
  'images/ui/nav/nav-events.webp',
  'images/ui/nav/nav-alliance.webp',
  'images/ui/nav/nav-backpack.webp',
  'images/ui/hub/hub-castle.webp',
  'images/ui/hub/hub-arena.webp',
  'images/ui/res/res-gold.webp',
  'images/ui/res/res-wood.webp',
  'images/ui/res/res-stone.webp',
  'images/ui/res/res-crystal.webp',
];

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    react(),
    arenaAssetVersions(),
    VitePWA({
      registerType: 'autoUpdate',
      minify: false,
      includeAssets: ['images/ui/loading-background.webp'],
      manifest: {
        name: 'Age of Blood',
        short_name: 'Age of Blood',
        theme_color: '#0a0806',
        background_color: '#0a0806',
        display: 'standalone',
        icons: [],
      },
      workbox: {
        mode: 'production',
        globPatterns: PWA_PRECACHE,
        globIgnores: ['**/battle-*.js', '**/battle-*.css', '**/web3-*.js'],
        // Гигиена SW: новый воркер активируется сразу и берёт управление, старый
        // precache вычищается. Иначе после редеплоя старый SW продолжал отдавать
        // прежний index.html со ссылками на удалённые чанки → «временный сбой».
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // /admin is excluded so the service worker never serves a stale cached
        // app-shell there — the admin route must always hit the network for the
        // current index.html, or a returning player's old SW renders the game
        // instead of the login screen.
        // /arena is the standalone battle engine loaded in an iframe: without it
        // here the SW's navigateFallback served the SPA (город) for the iframe's
        // document request, so the battle rendered the home screen + controls.
        navigateFallbackDenylist: [/^\/api/, /^\/health/, /^\/admin/, /^\/arena/],
        runtimeCaching: [
          {
            // Листы героев/эффектов движка боя с версией в адресе (?v=хэш):
            // содержимое по такому адресу не меняется — отдаём из кэша без сети,
            // и бой с уже виденными героями открывается сразу.
            urlPattern: /\/arena\/assets\/.+\.(webp|png|jpe?g)\?(.*&)?v=/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'aob-arena-sheets',
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /\/assets\/battle-.+\.(js|css)$/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'aob-battle-chunks' },
          },
          {
            urlPattern: /\/images\/.+\.(webp|png|jpg|jpeg)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'aob-images',
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
  build: {
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Async-only стек (Solana + Buffer-полифилл) НЕ загоняем в eager
          // vendor: он нужен только на пути оплаты/кошелька и подтягивается
          // динамическим import (ensureBuffer.js → solanaPay.js / walletFunds.js).
          // Иначе catch-all ниже клал ~200 КБ web3.js и 30 КБ buffer в
          // стартовую загрузку, а ленивый import был бессмысленным.
          if (/node_modules[\\/](@solana|buffer|base64-js|ieee754|bn\.js|borsh|tweetnacl)[\\/]/.test(id)) {
            return undefined;
          }
          if (id.includes('node_modules')) {
            if (id.includes('react-dom') || id.includes('react/')) return 'vendor-react';
            if (id.includes('@fontsource')) return 'vendor-fonts';
            return 'vendor';
          }
          if (id.includes('/components/BattleScene')) return 'battle';
          if (id.includes('/components/Web3TokenPanel') || id.includes('/components/LeaderboardsPanel')) {
            return 'web3-rating';
          }
          if (id.includes('/tabs/WalletTab') || id.includes('/tabs/ExpertiseTab')) return 'tabs-secondary';
          if (id.includes('/components/OnboardingGuide')) return 'onboarding';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
      '/health': { target: API_TARGET, changeOrigin: true },
    },
  },
});
