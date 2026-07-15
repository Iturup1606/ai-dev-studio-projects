import { fmt } from '../utils/gameFormat';
import { heroCodexPortraitSrc, DEFAULT_LORD_AVATAR_TEMPLATE_ID } from '../data/heroesCatalog';
import { useI18n } from '../i18n';

export default function HubProfileCard({
  lord,
  lordNick,
  lordAvatarSrc,
  power = 0,
  vip,
  vipNotify = false,
  onProfileClick,
}) {
  const { t } = useI18n();
  const xpPercent = Math.min(100, Math.round((lord.xp / (lord.xpToNext || 1)) * 100));
  const avatarSrc = lordAvatarSrc || heroCodexPortraitSrc(DEFAULT_LORD_AVATAR_TEMPLATE_ID);

  return (
    <button
      type="button"
      className="hub-profile-card"
      data-testid="hub-profile-card"
      onClick={onProfileClick}
      aria-label={t('hub.lordProfile')}
    >
      <div className="hub-profile-card__avatar">
        {avatarSrc ? (
          <img
            src={avatarSrc}
            alt=""
            onError={(e) => { e.target.style.display = 'none'; }}
          />
        ) : (
          <span className="hub-profile-card__avatar-fallback">👑</span>
        )}
      </div>
      <div className="hub-profile-card__body">
        <div className="hub-profile-card__head">
          <span className="hub-profile-card__name">{lordNick || t('common.lord')}</span>
          <span className="hub-profile-card__level">{t('common.lvlShort', { n: lord.level })}</span>
        </div>
        <div className="hub-profile-card__xp" aria-label={t('hubProfile.xpAria', { xp: lord.xp, max: lord.xpToNext })}>
          <div className="hub-profile-card__xp-fill" style={{ width: `${xpPercent}%` }} />
          <span className="hub-profile-card__xp-text">{fmt(lord.xp)}/{fmt(lord.xpToNext)}</span>
        </div>
        <div className="hub-profile-card__badges">
          <span className="hub-profile-card__bm">{t('common.power')} {fmt(power)}</span>
          <span className="hub-profile-card__vip">
            VIP {vip?.level || 0}
            {vipNotify && <span className="hub-profile-card__vip-dot" aria-hidden />}
          </span>
        </div>
      </div>
    </button>
  );
}
