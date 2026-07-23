import React, { useState, useEffect, useMemo } from 'react';
import { translateEn as t } from '../i18n';

// ── modals/IntroScreen.jsx ──
// Вступительный экран всегда на английском (единый язык лендинга для новых
// игроков) — используем translateEn вместо локале-зависимого t.
export default function IntroScreen({ onEnter }) {
  const loreLines = useMemo(() => Array.from({ length: 10 }, (_, i) => t(`intro.lore${i + 1}`)), []);
  const loadingPhrases = useMemo(() => Array.from({ length: 8 }, (_, i) => t(`loading.phrase${i + 1}`)), []);
  const [phase, setPhase]       = useState('lore');    // lore | form | loading | done
  const [loreIdx, setLoreIdx]   = useState(0);
  const [nick, setNick]         = useState('');
  const [nickErr, setNickErr]   = useState('');
  const [gender, setGender]     = useState('male');
  const [loadMsg, setLoadMsg]   = useState(loadingPhrases[0]);
  const [loadPct, setLoadPct]   = useState(0);
  const [msgIdx, setMsgIdx]     = useState(0);

  // Лоровые фразы — листаются автоматически
  useEffect(() => {
    if (phase !== 'lore') return;
    if (loreIdx >= loreLines.length) { setPhase('form'); return; }
    const timer = setTimeout(() => setLoreIdx(i => i + 1), loreIdx === 0 ? 600 : 1200);
    return () => clearTimeout(timer);
  }, [loreIdx, phase, loreLines.length]);

  // Прогресс-бар и сообщения при загрузке
  useEffect(() => {
    if (phase !== 'loading') return;
    const msgTimer = setInterval(() => {
      setMsgIdx(i => {
        const next = (i + 1) % loadingPhrases.length;
        setLoadMsg(loadingPhrases[next]);
        return next;
      });
    }, 700);
    const pctTimer = setInterval(() => {
      setLoadPct(p => {
        if (p >= 100) { clearInterval(pctTimer); return 100; }
        return p + Math.random() * 18;
      });
    }, 400);
    return () => { clearInterval(msgTimer); clearInterval(pctTimer); };
  }, [phase]);

  // Когда бар дошёл до 100 — вызываем onEnter
  useEffect(() => {
    if (loadPct >= 100 && phase === 'loading') {
      const doneTimer = setTimeout(() => { setPhase('done'); onEnter(nick.trim(), gender); }, 400);
      return () => clearTimeout(doneTimer);
    }
  }, [loadPct, phase, nick, onEnter]);

  function handleSubmit() {
    const n = nick.trim();
    if (!n) { setNickErr(t('intro.errEmpty')); return; }
    if (n.length < 2) { setNickErr(t('intro.errShort')); return; }
    if (n.length > 18) { setNickErr(t('intro.errLong')); return; }
    setNickErr('');
    if (navigator.vibrate) navigator.vibrate([60, 30, 60]);
    setPhase('loading');
    setLoadPct(0);
  }

  return (
    <div className="intro-screen">
      {/* Фоновая фотография (положи файл в public/images/ui/loading-background.jpg) */}
      <img
        className="intro-bg-photo"
        src="/images/ui/loading-background.webp"
        alt=""
        onError={e => { e.target.style.display = 'none'; }}
      />

      {/* Фоновые частицы */}
      <div className="intro-embers">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className="intro-ember"
            style={{ left:`${Math.random()*100}%`, animationDelay:`${i*0.4}s`, animationDuration:`${5+Math.random()*5}s` }} />
        ))}
      </div>

      {/* Логотип */}
      <div className={`intro-logo ${phase !== 'lore' ? 'intro-logo-small' : ''}`}>
        <h1 className="intro-game-title">Age of<br/>Blood</h1>
        <p className="intro-game-sub">⚔ Battle for Eradon ⚔</p>
      </div>

      {/* Лоровые фразы */}
      {phase === 'lore' && (
        <div className="intro-lore">
          {loreLines.slice(0, loreIdx).map((line, i) => (
            <p key={i} className={`intro-lore-line ${i === loreIdx - 1 ? 'intro-lore-new' : 'intro-lore-old'}`}>
              {line}
            </p>
          ))}
          <button className="intro-skip-btn" onClick={() => { setLoreIdx(loreLines.length); }}>
            {t('intro.skip')}
          </button>
        </div>
      )}

      {/* Форма ввода ника */}
      {phase === 'form' && (
        <div className="intro-form">
          <div className="intro-scroll-wrap">
            <div className="intro-scroll">
              <p className="intro-scroll-title">{t('intro.scrollTitle')}</p>
              <p className="intro-scroll-desc">
                {t('intro.scrollDesc1')}<br/>
                {t('intro.scrollDesc2')}
              </p>

              <div className="intro-input-wrap">
                <span className="intro-input-crown">👑</span>
                <input
                  className={`intro-input ${nickErr ? 'intro-input-error' : ''}`}
                  type="text"
                  placeholder={t('intro.namePlaceholder')}
                  maxLength={18}
                  value={nick}
                  onChange={e => { setNick(e.target.value); setNickErr(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleSubmit()}
                  autoFocus
                />
              </div>
              {nickErr && <p className="intro-nick-err">{nickErr}</p>}
              <p className="intro-input-hint">{nick.length}/18</p>

              <div className="intro-gender-row">
                <button type="button"
                  className={`intro-gender-btn ${gender==='male'?'intro-gender-active':''}`}
                  onClick={() => setGender('male')}>{t('intro.genderMale')}</button>
                <button type="button"
                  className={`intro-gender-btn ${gender==='female'?'intro-gender-active':''}`}
                  onClick={() => setGender('female')}>{t('intro.genderFemale')}</button>
              </div>

              <button className="intro-enter-btn" onClick={handleSubmit}>
                <span>{t('intro.enter')}</span>
                <span className="intro-enter-arrow">⚔</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Загрузка */}
      {phase === 'loading' && (
        <div className="intro-loading">
          <div className="intro-loading-sword">⚔️</div>
          <p className="intro-loading-msg">{loadMsg}</p>
          <div className="intro-bar-wrap">
            <div className="intro-bar-fill" style={{ width: `${Math.min(100, loadPct)}%` }} />
          </div>
          <p className="intro-loading-pct">{Math.min(100, Math.floor(loadPct))}%</p>
          <p className="intro-loading-lord">{t('intro.loadingLord', { nick })}</p>
        </div>
      )}
    </div>
  );
}

