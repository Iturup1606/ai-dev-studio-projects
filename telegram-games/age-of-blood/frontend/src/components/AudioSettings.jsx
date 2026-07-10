import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { audioManager } from '../audio/AudioManager';

export default function AudioSettings() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(() => audioManager.snapshot());

  useEffect(() => audioManager.subscribe(setSettings), []);

  const musicOn = settings.musicEnabled && settings.musicVolume > 0;

  return (
    <div className={`audio-settings${open ? ' audio-settings--open' : ''}`}>
      {open && (
        <div className="audio-settings__panel" role="dialog" aria-label={t('audio.settings')}>
          <div className="audio-settings__head">
            <strong>{t('audio.settings')}</strong>
            <button type="button" className="audio-settings__close" onClick={() => setOpen(false)} aria-label={t('common.close')}>×</button>
          </div>

          <label className="audio-settings__toggle">
            <span>{t('audio.music')}</span>
            <input type="checkbox" checked={settings.musicEnabled} onChange={(e) => audioManager.setMusicEnabled(e.target.checked)} />
          </label>
          <label className="audio-settings__range">
            <span>{t('audio.musicVolume')}</span>
            <output>{Math.round(settings.musicVolume * 100)}%</output>
            <input type="range" min="0" max="1" step="0.05" value={settings.musicVolume} onChange={(e) => audioManager.setMusicVolume(e.target.value)} />
          </label>

          <label className="audio-settings__toggle">
            <span>{t('audio.effects')}</span>
            <input type="checkbox" checked={settings.sfxEnabled} onChange={(e) => audioManager.setSfxEnabled(e.target.checked)} />
          </label>
          <label className="audio-settings__range">
            <span>{t('audio.effectsVolume')}</span>
            <output>{Math.round(settings.sfxVolume * 100)}%</output>
            <input type="range" min="0" max="1" step="0.05" value={settings.sfxVolume} onChange={(e) => audioManager.setSfxVolume(e.target.value)} />
          </label>
        </div>
      )}

      <button
        type="button"
        className="audio-settings__button"
        onClick={() => { audioManager.unlock(); setOpen((value) => !value); }}
        aria-label={musicOn ? t('audio.mute') : t('audio.enable')}
        aria-expanded={open}
        title={t('audio.settings')}
      >
        <span aria-hidden>{musicOn ? '♫' : '♪'}</span>
        {!musicOn && <i aria-hidden />}
      </button>
    </div>
  );
}
