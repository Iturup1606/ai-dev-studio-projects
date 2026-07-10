const STORAGE_KEY = 'aob_audio_settings_v1';

const MUSIC_TRACKS = {
  main: '/audio/main-theme.mp3',
  world: '/audio/world-map.mp3',
  battle: '/audio/battle-theme.mp3',
  tower: '/audio/tower-theme.mp3',
  arena: '/audio/arena-theme.mp3',
};

const SFX_TRACKS = {
  click: '/audio/ui-click.mp3',
  reward: '/audio/reward.mp3',
  chest: '/audio/chest-open.mp3',
  claim: '/audio/claim.mp3',
  error: '/audio/error.mp3',
  levelUp: '/audio/level-up.mp3',
  battleStart: '/audio/battle-start.mp3',
  victory: '/audio/victory.mp3',
  defeat: '/audio/defeat.mp3',
};

const DEFAULT_SETTINGS = {
  musicEnabled: true,
  sfxEnabled: true,
  musicVolume: 0.3,
  sfxVolume: 0.62,
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { ...DEFAULT_SETTINGS, ...(saved || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function clampVolume(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

class AudioManager {
  constructor() {
    this.settings = loadSettings();
    this.scene = 'main';
    this.current = null;
    this.unlocked = false;
    this.listeners = new Set();
    this.fadeFrame = null;
    this.lastClickAt = 0;
    this.handleFirstGesture = this.handleFirstGesture.bind(this);
    this.handleGlobalClick = this.handleGlobalClick.bind(this);
    this.handleVisibility = this.handleVisibility.bind(this);

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.handleFirstGesture, { capture: true, once: true });
      window.addEventListener('keydown', this.handleFirstGesture, { capture: true, once: true });
      window.addEventListener('click', this.handleGlobalClick, true);
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot() {
    return { ...this.settings, unlocked: this.unlocked, scene: this.scene };
  }

  emit() {
    const value = this.snapshot();
    this.listeners.forEach((listener) => listener(value));
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch { /* Storage can be unavailable in private WebViews. */ }
    this.emit();
  }

  handleFirstGesture() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.emit();
    if (this.settings.musicEnabled) this.transitionTo(this.scene);
  }

  unlock() {
    this.handleFirstGesture();
  }

  handleGlobalClick(event) {
    const control = event.target?.closest?.('button, a, [role="button"]');
    if (!control || control.matches(':disabled, [aria-disabled="true"]')) return;
    const now = Date.now();
    if (now - this.lastClickAt < 70) return;
    this.lastClickAt = now;
    this.playSfx('click', { volumeScale: 0.42 });
  }

  handleVisibility() {
    if (!this.current) return;
    if (document.hidden) {
      this.current.pause();
    } else if (this.unlocked && this.settings.musicEnabled) {
      this.current.play().catch(() => {});
    }
  }

  setScene(scene) {
    const next = MUSIC_TRACKS[scene] ? scene : 'main';
    if (next === this.scene && this.current) return;
    this.scene = next;
    this.emit();
    if (this.unlocked && this.settings.musicEnabled) this.transitionTo(next);
  }

  transitionTo(scene) {
    const src = MUSIC_TRACKS[scene];
    if (!src) return;
    if (this.current?.dataset?.scene === scene) {
      this.current.volume = this.settings.musicVolume;
      this.current.play().catch(() => {});
      return;
    }

    const previous = this.current;
    const next = new Audio();
    next.preload = 'auto';
    next.loop = true;
    next.src = src;
    next.dataset.scene = scene;
    next.volume = 0;
    this.current = next;

    next.play().then(() => this.crossfade(previous, next)).catch(() => {
      if (this.current === next) this.current = previous;
    });
  }

  crossfade(previous, next) {
    if (this.fadeFrame) cancelAnimationFrame(this.fadeFrame);
    const started = performance.now();
    const duration = 1400;
    const target = this.settings.musicVolume;
    const previousStart = previous?.volume || 0;
    const step = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = progress * progress * (3 - 2 * progress);
      next.volume = clampVolume(target * eased);
      if (previous) previous.volume = clampVolume(previousStart * (1 - eased));
      if (progress < 1) {
        this.fadeFrame = requestAnimationFrame(step);
      } else {
        if (previous) {
          previous.pause();
          previous.removeAttribute('src');
          previous.load();
        }
        this.fadeFrame = null;
      }
    };
    this.fadeFrame = requestAnimationFrame(step);
  }

  setMusicEnabled(enabled) {
    this.settings.musicEnabled = Boolean(enabled);
    this.save();
    if (this.settings.musicEnabled) {
      this.unlock();
      this.transitionTo(this.scene);
    } else if (this.current) {
      const audio = this.current;
      const start = audio.volume;
      const started = performance.now();
      const fade = (now) => {
        const progress = Math.min(1, (now - started) / 320);
        audio.volume = clampVolume(start * (1 - progress));
        if (progress < 1) requestAnimationFrame(fade);
        else audio.pause();
      };
      requestAnimationFrame(fade);
    }
  }

  setSfxEnabled(enabled) {
    this.settings.sfxEnabled = Boolean(enabled);
    this.save();
  }

  setMusicVolume(value) {
    this.settings.musicVolume = clampVolume(value);
    if (this.current && this.settings.musicEnabled) this.current.volume = this.settings.musicVolume;
    this.save();
  }

  setSfxVolume(value) {
    this.settings.sfxVolume = clampVolume(value);
    this.save();
  }

  playSfx(name, { volumeScale = 1 } = {}) {
    if (!this.unlocked || !this.settings.sfxEnabled || !SFX_TRACKS[name]) return;
    const audio = new Audio(SFX_TRACKS[name]);
    audio.preload = 'auto';
    audio.volume = clampVolume(this.settings.sfxVolume * volumeScale);
    audio.play().catch(() => {});
  }
}

export const audioManager = new AudioManager();
export { MUSIC_TRACKS, SFX_TRACKS };
