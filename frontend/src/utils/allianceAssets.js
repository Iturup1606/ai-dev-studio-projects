import { assetUrl } from './imageAssets';

/**
 * Пути к ассетам альянса из пакета alliance-ui-pack-v1 (1.9.22).
 *
 * Единая точка: Service Worker кэширует /images/*, поэтому все ссылки идут
 * через assetUrl с общей версией ASSET_VER — иначе после подмены картинки
 * игроки продолжали бы видеть старую (ровно этим уже ловили в 1.9.0).
 *
 * @param {string} rel путь внутри пакета без расширения, например
 *   'nav/nav-overview' или 'chests/weekly-chest-1'.
 */
export function allianceAsset(rel) {
  return assetUrl(`/images/alliance/v2/${rel}.webp`);
}

/** Фон вкладки — декоративный нижний слой (см. README пакета). */
export function allianceBg(tabId) {
  const file = {
    overview: 'alliance-overview-bg',
    development: 'alliance-development-bg',
    battles: 'alliance-battles-bg',
    members: 'alliance-members-bg',
    chat: 'alliance-chat-bg',
  }[tabId] || 'alliance-overview-bg';
  return allianceAsset(`bg/${file}`);
}
